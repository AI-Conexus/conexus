import type { Answered, WriteOperation } from '@conexus/connectors'
import { connectorOf } from '@conexus/connectors'
import type { AgentId, ConnectionId, PersonId } from '@conexus/contracts'
import { ConnectorId, OperationId } from '@conexus/contracts'
import { memberScope } from '../../infra/database/database.ts'
import type { Scalar } from '../../infra/failure.ts'
import { Failure } from '../../infra/failure.ts'
import type { Principal } from '../../modules/access/index.ts'
import { chosenIn } from '../../modules/access/index.ts'
import type { Declared } from '../../platform/identity/index.ts'
import { roleOfSpeaker, speakerOf, withinVersion } from '../../platform/identity/index.ts'
import type { OpenedConnection } from './executor.ts'
import { bearerOf } from './executor.ts'
import { keyRefused } from './key-state.ts'
import { offeredIn } from './offered.ts'
import { issuesOf } from './read.ts'
import type { Deps } from './rows.ts'
import { whoOf } from './rows.ts'
import type { TurnKey } from './scope.ts'
import { idsOf } from './scope.ts'
import { openedIn } from './testing.ts'
import type { TokenFailure } from './tokens.ts'
import { sessionFor } from './tokens.ts'
import type { Returned, Wrote } from './wrote.ts'

/** A person talking to a draft; the funnel reads their role on every call, so the request carries none. */
type Person = Readonly<{ kind: 'PERSON'; personId: PersonId }>
type Agent = Readonly<{ kind: 'AGENT'; personId: PersonId; declared: Declared }>

/**
 * One write an agent asks for. A published version speaks by the role of who runs it within what it
 * declares, and is named by `agentId` and `number` (a version has no id of its own); a person
 * talking to a draft, which has no version, speaks by their role. The role is read again on every
 * call.
 */
export type WriteRequest = Readonly<{
  scope: Principal
  connectionId: ConnectionId
  operation: OperationId
  input: unknown
  turn: TurnKey
  signal?: AbortSignal
}> &
  (Readonly<{ speaker: Person }> | Readonly<{ speaker: Agent; agentId: AgentId; number: number }>)

/**
 * What the model and the screen are told of a write. `WRITE_UNCERTAIN` means the request may have
 * reached the provider and the Hub does not know. `returned` is what the provider answered, whole,
 * null when nothing came back. The kinds after it are the failures where nothing was sent.
 */
export type Written =
  | Readonly<{ kind: 'OK'; value: unknown; returned: Returned }>
  | Readonly<{ kind: 'NOT_IN_ROLE' }>
  | Readonly<{ kind: 'NOT_GRANTED' }>
  | Readonly<{ kind: 'WRITE_UNCERTAIN'; returned: Returned | null }>
  | Readonly<{ kind: 'UNREACHABLE' }>
  | Readonly<{ kind: 'DEADLINE' }>
  | Exclude<Answered<unknown>, { kind: 'OK' }>

/** What every line about this write says: scalars, never a field of the input (S40). */
function aboutOf(a: WriteRequest, connector?: string): Record<string, Scalar> {
  return {
    companyId: a.scope.companyId,
    connectionId: a.connectionId,
    ...(connector === undefined ? {} : { connector }),
    operation: a.operation,
    ...('agentId' in a
      ? { agentId: a.agentId, versionNumber: a.number }
      : { personId: a.speaker.personId }),
  }
}

type Ended = Wrote<unknown> | TokenFailure | { kind: 'DEADLINE' }

/** What an ended call is for the model: a send whose end is unknown is `WRITE_UNCERTAIN`, the rest of the failures were not taken. */
function writtenOf(ended: Ended): Written {
  switch (ended.kind) {
    case 'OK':
      return { kind: 'OK', value: ended.value, returned: ended.returned }
    case 'UNCERTAIN':
      return { kind: 'WRITE_UNCERTAIN', returned: ended.returned }
    case 'REFUSED':
    case 'AUTH_REFUSED':
    case 'TOKEN_EXPIRED':
    case 'UNREADABLE':
      return { kind: ended.kind, native: ended.native }
    case 'BUSY':
      return ended
    case 'UNREACHABLE':
    case 'APP_REFUSED':
      return { kind: 'UNREACHABLE' }
    case 'DEADLINE':
      return ended
    default:
      return ended satisfies never
  }
}

type Admitted =
  | Readonly<{
      kind: 'ADMITTED'
      opened: OpenedConnection
      operation: WriteOperation<unknown, unknown>
    }>
  | Readonly<{ kind: 'NOT_IN_ROLE' | 'NOT_GRANTED' }>

/**
 * The connection the conversation chose and the Projeto offers, opened, and the write the connector
 * declares, in one short read; then the role's answer, read now, never kept. A refusal's reason is
 * in the log only: the model hears the kind (S10).
 */
async function admitted(deps: Deps, a: WriteRequest): Promise<Admitted> {
  const { scope } = a
  function refused(kind: 'NOT_IN_ROLE' | 'NOT_GRANTED', reason: string, role?: string | null) {
    deps.log.info(
      { ...aboutOf(a), reason, ...(role == null ? {} : { role }) },
      'CONNECTOR_WRITE_REFUSED',
    )
    return { kind }
  }
  if (!chosenIn(scope.choice, a.connectionId)) return refused('NOT_GRANTED', 'NOT_CHOSEN')
  const found = await deps.database.read(memberScope(scope), async (tx) => {
    const person = await speakerOf(tx, scope.companyId, scope.personId)
    const [row] = await offeredIn(tx, idsOf(scope), a.connectionId)
    return person === undefined || row === undefined
      ? undefined
      : {
          person,
          connector: row.connector,
          opened: await openedIn(deps, tx, {
            companyId: scope.companyId,
            connectionId: a.connectionId,
          }),
        }
  })
  if (found === undefined) return refused('NOT_GRANTED', 'NOT_OFFERED')
  const operation = connectorOf(found.connector)?.writes?.find((each) => each.id === a.operation)
  // The tool is built from the version's declared writes: an id that is no write is the caller's mistake.
  if (operation === undefined) throw new Failure('REQUEST_MALFORMED')
  const speaker =
    a.speaker.kind === 'PERSON' ? found.person : withinVersion(found.person, a.speaker.declared)
  const allowed = await deps.identity.mayUse(scope.companyId, speaker, {
    connectionId: a.connectionId,
    connectorId: ConnectorId.parse(found.connector),
    operationId: OperationId.parse(a.operation),
  })
  if (!allowed) return refused('NOT_IN_ROLE', 'NOT_IN_ROLE', roleOfSpeaker(speaker))
  return { kind: 'ADMITTED', opened: found.opened, operation }
}

/** A token, then the one send, in the connection's turn; every step before the send that fails is a failure where nothing left. */
async function sendOnce(
  deps: Deps,
  a: WriteRequest,
  admit: Extract<Admitted, { kind: 'ADMITTED' }>,
  input: unknown,
  endsAt: number,
): Promise<Ended> {
  const { opened, operation } = admit
  const viewer = { person: { id: a.scope.personId }, companyId: a.scope.companyId }
  function left() {
    return Math.max(1, Math.floor(endsAt - performance.now()))
  }
  return sessionFor(deps, memberScope(whoOf(viewer)), opened).once(
    (token) => deps.executor.write(opened, bearerOf(token), operation, input, left()),
    AbortSignal.timeout(left()),
  )
}

/** The line for what came of the send: scalars only, and the id the write declares when the answer has one, under a name of the Hub's own (S40). */
function logSent(
  deps: Deps,
  a: WriteRequest,
  connector: string,
  operation: WriteOperation<unknown, unknown>,
  written: Written,
): void {
  const about = aboutOf(a, connector)
  if (written.kind === 'OK') {
    const id = operation.idOf(written.value)
    deps.log.info({ ...about, ...(id === null ? {} : { writtenId: id }) }, 'CONNECTOR_WRITE_SENT')
  } else if (written.kind === 'WRITE_UNCERTAIN') {
    deps.log.info(about, 'CONNECTOR_WRITE_UNCERTAIN')
  } else {
    deps.log.info({ ...about, result: written.kind }, 'CONNECTOR_WRITE_REFUSED')
  }
}

/**
 * One write of a provider for an agent (card 24.5, U1), the twin of `readThrough` with the same
 * `mayUse`: the role and the release first, then the one send. The Hub never sends it again by
 * itself, and no database connection is held while the provider answers (D22).
 */
export async function writeThrough(deps: Deps, a: WriteRequest): Promise<Written> {
  const admit = await admitted(deps, a)
  if (admit.kind !== 'ADMITTED') return admit
  const { opened, operation } = admit
  const connector = opened.connector.id
  const parsed = operation.input.safeParse(a.input)
  // The kit's own schema judges the input: nothing is sent when it refuses.
  if (!parsed.success) {
    deps.log.info({ ...aboutOf(a, connector), reason: 'INPUT_INVALID' }, 'CONNECTOR_INPUT_REFUSED')
    const message = issuesOf(parsed.error)
    return { kind: 'REFUSED', native: { status: 400, code: 'INPUT_INVALID', message, body: null } }
  }
  const turn = await deps.limits.inTurn(
    opened.id,
    deps.callDeadlineMs,
    (waitedMs) =>
      sendOnce(deps, a, admit, parsed.data, performance.now() + deps.callDeadlineMs - waitedMs),
    a.signal,
  )
  const written = writtenOf(turn)
  if (written.kind === 'AUTH_REFUSED') {
    const at = { companyId: a.scope.companyId, connectionId: a.connectionId }
    await keyRefused(deps, memberScope(a.scope), at, { linkedAt: opened.linkedAt })
  }
  logSent(deps, a, connector, operation, written)
  return written
}

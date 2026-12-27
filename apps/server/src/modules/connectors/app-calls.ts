import type { ConnectorAnswer } from '@conexus/app-contract'
import { connectorOf } from '@conexus/connectors'
import type { AppHost } from '@conexus/contracts'
import { CALL_DEADLINE_MS, ConnectionId, OperationId } from '@conexus/contracts'
import { and, asc, eq } from 'drizzle-orm'
import type { ConnectorCall } from '../../hub/apps/public.ts'
import type { ReadTx } from '../../infra/database/database.ts'
import { memberScope } from '../../infra/database/database.ts'
import type { Declared, Speaker } from '../../platform/identity/index.ts'
import { speakerOf, withinVersion } from '../../platform/identity/index.ts'
import { readOf } from './grants.ts'
import type { ReadAnswer } from './read.ts'
import { readThrough } from './read.ts'
import type { Deps } from './rows.ts'
import { usable } from './rows.ts'
import { connection, projectConnection } from './schema.ts'
import { openedIn } from './testing.ts'

/** What the apps' door gives of a call: who, the version the session gets and its manifest. */
export type AppDoorPort = (input: { host: AppHost; headers: Headers }) => Promise<ConnectorCall>

type Call = Readonly<{
  host: AppHost
  headers: Headers
  body: Readonly<{
    connector: string
    operation: string
    connection: string | null
    input: unknown
    deadlineMs: number
  }>
}>

const NOT_GRANTED: ConnectorAnswer = { kind: 'NOT_GRANTED' }

/** What of the provider's answer an app may see: the status, code and message, never its body (S41, C51). */
function cutForApp(answered: Exclude<ReadAnswer, { kind: 'NOT_IN_ROLE' }>): ConnectorAnswer {
  switch (answered.kind) {
    case 'REFUSED':
    case 'AUTH_REFUSED':
    case 'UNREADABLE': {
      const { status, code, message } = answered.native
      return { kind: answered.kind, native: { status, code, message } }
    }
    default:
      return answered
  }
}

type Granting = Extract<ConnectorCall, { kind: 'CALL' }>

/** The Projeto's connections of a connector that are ACTIVE, oldest first. */
function grantedTo(call: Granting, connector: string) {
  const { companyId, projectId } = call.ids
  const scope = memberScope({ personId: call.caller.personId, companyId })
  function rows(tx: ReadTx) {
    return tx
      .select({ id: connection.id, name: connection.name })
      .from(projectConnection)
      .innerJoin(connection, eq(connection.id, projectConnection.connectionId))
      .where(
        and(
          eq(projectConnection.projectId, projectId),
          eq(projectConnection.connectorId, connector),
          usable,
        ),
      )
      .orderBy(asc(connection.linkedAt))
  }
  return { scope, companyId, projectId, rows }
}

/** The connection the app named; one that names none gets the only one there is. */
function chosenOf<T extends { name: string }>(found: readonly T[], name: string | null) {
  if (name !== null) return found.find((row) => row.name === name)
  return found.length === 1 ? found[0] : undefined
}

/**
 * Who a call reads as. The published app is held to its manifest, not to its user's role: publishing
 * checked what it declares against the publisher's (decision C1). Nobody published the Prévia's
 * version, so there its user's role, read now, also holds it.
 */
async function speakerIn(tx: ReadTx, call: Granting, declared: Declared) {
  switch (call.environment) {
    case 'published':
      return { kind: 'VERSION', declared } satisfies Speaker
    case 'preview': {
      const person = await speakerOf(tx, call.ids.companyId, call.caller.personId)
      return person === undefined ? undefined : withinVersion(person, declared)
    }
    default:
      return call.environment satisfies never
  }
}

/**
 * The app's read through a connector (step 20): the app's session by the apps' door, then in one
 * short transaction the grant and the seal (D22), then the call with no connection held. Every
 * refusal of admission is the same NOT_GRANTED (S10): not declared by the version, not the kit's, not
 * a read, not released, ambiguous without a name, or a key that must be connected again. A
 * conference's call reads nothing: no connection is released to it.
 */
export function createAppCalls(deps: Deps, door: AppDoorPort) {
  return {
    async call(input: Call): Promise<ConnectorAnswer> {
      const { body } = input
      const call = await door(input)
      if (call.kind === 'CHECK') return NOT_GRANTED
      const declared = call.manifest.connectors?.find((one) => one.connector === body.connector)
      const connector = connectorOf(body.connector)
      const operation = connector === undefined ? undefined : readOf(connector, body.operation)
      if (
        declared === undefined ||
        !declared.operations.includes(body.operation) ||
        connector === undefined ||
        operation === undefined
      )
        return NOT_GRANTED
      const { scope, companyId, projectId, rows } = grantedTo(call, connector.id)
      const opened = await deps.database.read(scope, async (tx) => {
        const found = await rows(tx)
        const chosen = chosenOf(found, body.connection)
        if (chosen === undefined) return undefined
        const connectionId = ConnectionId.parse(chosen.id)
        const speaker = await speakerIn(tx, call, [
          { connectionId, operation: OperationId.parse(operation.id) },
        ])
        if (speaker === undefined) return undefined
        const at = await openedIn(deps, tx, { companyId, connectionId })
        return at === undefined ? undefined : { at, speaker }
      })
      if (opened === undefined) return NOT_GRANTED
      const answered = await readThrough(deps, {
        by: 'app',
        ids: { companyId, projectId },
        viewer: { person: { id: call.caller.personId }, companyId },
        speaker: opened.speaker,
        opened: opened.at,
        operation,
        input: body.input,
        deadlineMs: Math.min(body.deadlineMs, CALL_DEADLINE_MS),
      })
      // Only the Prévia's user may lack the role; the app answers it as any other refusal (S10).
      return answered.kind === 'NOT_IN_ROLE' ? NOT_GRANTED : cutForApp(answered)
    },

    /** The names the app may pass as `connection`; none for a connector its version did not declare. */
    async names(input: { host: AppHost; headers: Headers; connector: string }) {
      const call = await door(input)
      if (call.kind === 'CHECK') return []
      if (call.manifest.connectors?.some((one) => one.connector === input.connector) !== true)
        return []
      const { scope, rows } = grantedTo(call, input.connector)
      const found = await deps.database.read(scope, (tx) => rows(tx))
      return found.map((row) => row.name)
    },
  }
}
export type AppCalls = ReturnType<typeof createAppCalls>

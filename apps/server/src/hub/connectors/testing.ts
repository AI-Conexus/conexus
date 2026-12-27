import { AccountRef } from '@conexus/connectors'
import type { CompanyId, ConnectionId, TestResult } from '@conexus/contracts'
import { and, eq, sql } from 'drizzle-orm'
import { open } from '../../infra/crypto/seal.ts'
import type { ReadTx } from '../../infra/database/database.ts'
import { memberScope } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { Checked } from './check.ts'
import { checked } from './check.ts'
import type { OpenedConnection } from './executor.ts'
import { acceptKeyIn, keyRecovered, refuseKeyIn } from './key-state.ts'
import { refuseRemoving } from './removing.ts'
import type { Deps, OfConnection } from './rows.ts'
import { columns, connectorIn, ofCompany, sealContext, sealedOf, viewOf, whoOf } from './rows.ts'
import { connection } from './tables.ts'
import { sessionFor } from './tokens.ts'

/**
 * A short command that admits and opens the seal, so no database connection is held while the
 * provider answers (data D22). The row's `linked_at` is kept as the database wrote it, to tell the
 * same row from one linked again meanwhile.
 */
export function opened(deps: Deps, input: OfConnection): Promise<OpenedConnection> {
  return deps.identity.commandAs(whoOf(input), 'manageConnections', async (tx) => {
    return openedIn(deps, tx, input)
  })
}

/** The connection's seal opened inside a transaction the caller admitted (an app call's grant is its admission). */
export async function openedIn(
  deps: Deps,
  tx: ReadTx,
  input: { companyId: CompanyId; connectionId: ConnectionId },
): Promise<OpenedConnection> {
  const [row] = await tx
    .select({
      connector: connection.connectorId,
      linkedAt: sql<string>`${connection.linkedAt}::text`,
      revision: connection.revision,
      accountRef: connection.accountRef,
    })
    .from(connection)
    .where(and(eq(connection.id, input.connectionId), eq(connection.companyId, input.companyId)))
  if (row === undefined) throw new Failure('CONNECTION_NOT_FOUND')
  const connector = connectorIn(deps, row.connector)
  // A connector the kit no longer has cannot rebuild its seal's context: the seal does not open.
  if (connector === undefined)
    throw new Failure('SEAL_REFUSED', { details: { reason: 'connector gone' } })
  const id = input.connectionId
  const context = sealContext({ id, companyId: input.companyId, connector })
  const credential = open(deps.sealKeys, context, await sealedOf(tx, id))
  const accountRef = row.accountRef === null ? null : AccountRef.parse(row.accountRef)
  return { id, linkedAt: row.linkedAt, connector, credential, revision: row.revision, accountRef }
}

/**
 * Testar's last step: the key's owner hears a working check or a refused key, on the row the first
 * step opened (its id and `linked_at`); the others say nothing about the key. A row removed
 * meanwhile is not found, and one being disconnected is refused.
 */
async function recorded(deps: Deps, input: OfConnection, opened: OpenedConnection, check: Checked) {
  const at = { companyId: input.companyId, connectionId: input.connectionId }
  const { view, fall, recovered } = await deps.identity.commandAs(
    whoOf(input),
    'manageConnections',
    async (tx) => {
      const used = { linkedAt: opened.linkedAt }
      const fall =
        check.result === 'AUTH_REFUSED' ? await refuseKeyIn(tx, at, used, input.person.id) : null
      const recovered =
        check.result === 'WORKING' && (await acceptKeyIn(tx, at, used, input.person.id))
      const [row] = await tx
        .select(columns)
        .from(connection)
        .where(
          and(
            ofCompany(input, input.connectionId),
            sql`${connection.linkedAt} = ${opened.linkedAt}::timestamptz`,
          ),
        )
      if (check.result === 'WORKING' || check.result === 'AUTH_REFUSED')
        await refuseRemoving(tx, input)
      if (row === undefined) {
        await refuseRemoving(tx, input)
        throw new Failure('CONNECTION_NOT_FOUND')
      }
      return { view: viewOf(row), fall, recovered }
    },
  )
  if (fall !== null) await deps.connectionRefused(fall)
  if (recovered) await keyRecovered(deps, at)
  return view
}

/** Testar: the three steps of the failure table, one check read between them (founder, 2026-10-30). */
export async function test(deps: Deps, input: OfConnection): Promise<TestResult> {
  const open = await deps.identity.commandAs(whoOf(input), 'manageConnections', async (tx) => {
    await refuseRemoving(tx, input)
    return openedIn(deps, tx, input)
  })
  // The connection's turn: an app's call on it finishes first, and the Testar never shares its token with one.
  const turn = await deps.limits.inTurn(open.id, deps.callDeadlineMs, () =>
    checked({ ...deps, session: sessionFor(deps, memberScope(whoOf(input)), open) }, open),
  )
  if ('kind' in turn)
    deps.log.info(
      { connectionId: open.id, connector: open.connector.id },
      'CONNECTOR_TEST_QUEUE_DEADLINE',
    )
  const check: Checked = 'kind' in turn ? { result: 'UNREACHABLE', native: null } : turn
  return { ...check, connection: await recorded(deps, input, open, check) }
}

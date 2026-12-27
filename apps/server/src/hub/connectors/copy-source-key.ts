import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { and, eq, sql } from 'drizzle-orm'
import type { CompanyScope } from '../../infra/database/database.ts'
import { keyRefused } from './key-state.ts'
import type { Deps } from './rows.ts'
import { connectorIn } from './rows.ts'
import { connection } from './tables.ts'

// What the copy asks of the connection's key: whether it may be tried, and a task's refusal of it.

type Where = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

function scope({ companyId }: Where): CompanyScope {
  return { kind: 'COMPANY', companyId, personId: null }
}

/** With the key refused, nothing is asked of the source until someone connects it again. */
export async function isRefused(deps: Deps, at: Where): Promise<boolean> {
  const [row] = await deps.database.read(scope(at), (tx) =>
    tx
      .select({ state: connection.state })
      .from(connection)
      .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId))),
  )
  return row?.state === 'NEEDS_REAUTH'
}

/**
 * Whether the key that works now was connected after a round started: that round spoke of another
 * key, and while it was open no round of the new one could start (card #2425).
 */
export async function replacedKeyWorks(deps: Deps, at: Where, startedAt: Date): Promise<boolean> {
  const [row] = await deps.database.read(scope(at), (tx) =>
    tx
      .select({ id: connection.id })
      .from(connection)
      .where(
        and(
          eq(connection.id, at.connectionId),
          eq(connection.companyId, at.companyId),
          eq(connection.state, 'ACTIVE'),
          // A `Date` keeps milliseconds, the column microseconds.
          sql`date_trunc('milliseconds', ${connection.linkedAt}) > ${startedAt.toISOString()}::timestamptz`,
        ),
      ),
  )
  return row !== undefined
}

export async function taskRefusedIn(deps: Deps, at: Where, startedAt: Date): Promise<void> {
  const [row] = await deps.database.read(scope(at), (tx) =>
    tx
      .select({ connector: connection.connectorId })
      .from(connection)
      .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId))),
  )
  if (row === undefined) return
  const connector = connectorIn(deps, row.connector)
  if (connector !== undefined && connector.auth.kind !== 'client_credentials') return
  await keyRefused(deps, scope(at), at, { startedAt })
}

import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { CompanyScope } from '../../platform/database.ts'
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

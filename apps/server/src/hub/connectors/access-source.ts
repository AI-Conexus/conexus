import { databaseOf } from '@conexus/connectors'
import { ConnectionId, OperationId } from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import type { AccessSources } from '../../modules/access/index.ts'
import { operationsOf, systemOf } from './catalog-subjects.ts'
import { offeredIn } from './offered.ts'
import type { Deps } from './rows.ts'
import { connectorIn } from './rows.ts'
import { connection } from './tables.ts'

/** The connections a place offers. */
export function accessSystems(deps: Pick<Deps, 'catalog' | 'log'>): AccessSources['systems'] {
  return async (tx, { companyId, place }) => {
    const projectId = place.kind === 'PROJECT' ? place.projectId : undefined
    const rows = await offeredIn(
      tx,
      projectId === undefined ? { companyId } : { companyId, projectId },
    )
    return rows.flatMap((row) => {
      // A database offers no operation: nothing for a grant to reach (F10).
      if (databaseOf(row.connector) !== undefined) return []
      const connector = connectorIn(deps, row.connector)
      if (connector === undefined) {
        deps.log.error({ companyId, connector: row.connector }, 'DATA_CONNECTOR_UNKNOWN')
        return []
      }
      return [systemOf(connector, { id: ConnectionId.parse(row.id), name: row.name })]
    })
  }
}

/** What one of the kit's operations does: a read, a write, or nothing the kit declares (`undefined`). */
export function accessEffect(deps: Pick<Deps, 'catalog'>): AccessSources['effectOf'] {
  return (connectorId, operationId) => {
    const connector = connectorIn(deps, connectorId)
    if (connector === undefined) return undefined
    const read = operationsOf(connector).some(
      (operation) => operation.id === operationId && operation.class === 'read',
    )
    if (read) return 'READ'
    return (connector.writes ?? []).some((operation) => operation.id === operationId)
      ? 'WRITE'
      : undefined
  }
}

/** The kit's operations of one of the company's connections, linked or not; none for another company's. */
export function accessOperations(deps: Pick<Deps, 'catalog'>): AccessSources['operationsOf'] {
  return async (tx, { companyId, connectionId }) => {
    const [row] = await tx
      .select({ connector: connection.connectorId })
      .from(connection)
      .where(and(eq(connection.companyId, companyId), eq(connection.id, connectionId)))
    if (row === undefined) return undefined
    const connector = connectorIn(deps, row.connector)
    if (connector === undefined) return []
    return [...operationsOf(connector), ...(connector.writes ?? [])].map((operation) =>
      OperationId.parse(operation.id),
    )
  }
}

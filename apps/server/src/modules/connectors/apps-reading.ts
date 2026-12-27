import type { AppReading, CompanyId, ConnectorId, LakeTableId } from '@conexus/contracts'
import { ConnectionId } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import { publishedAppsOf, tablesReadBy } from '../../hub/apps/public.ts'
import type { ReadTx } from '../../infra/database/database.ts'
import { projectConnection } from './schema.ts'

/** The company's lake tables as their copies marked them (copies, handed by `main.ts`: copies imports this subject). */
export type MarkedTablesOf = (
  tx: ReadTx,
) => Promise<
  readonly Readonly<{ id: LakeTableId; name: string; connectorId: ConnectorId; source: string }>[]
>

/**
 * The company's published apps that read a connection or a lake table (card of step C, U4): the
 * published version declares the connection's connector, held by the app's Projeto, or the table.
 */
export function appsReadingOf(markedTablesOf: MarkedTablesOf) {
  return async (tx: ReadTx, companyId: CompanyId): Promise<AppReading[]> => {
    const held = await tx
      .select({
        projectId: projectConnection.projectId,
        connectionId: projectConnection.connectionId,
        connector: projectConnection.connectorId,
      })
      .from(projectConnection)
      .where(eq(projectConnection.companyId, companyId))
    const lake = await markedTablesOf(tx)
    const reading: AppReading[] = []
    for (const one of await publishedAppsOf(tx, companyId)) {
      const declared = new Set((one.version.connectors ?? []).map((each) => each.connector))
      const connectionIds = held
        .filter((row) => row.projectId === one.projectId && declared.has(row.connector))
        .map((row) => ConnectionId.parse(row.connectionId))
      const tableIds = tablesReadBy(lake, one.version).map(({ id }) => id)
      if (connectionIds.length > 0 || tableIds.length > 0)
        reading.push({ projectId: one.projectId, name: one.name, connectionIds, tableIds })
    }
    return reading
  }
}

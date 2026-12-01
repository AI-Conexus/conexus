import type { AppReading, CompanyId } from '@conexus/hub-api'
import { ConnectionId } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { publishedAppsOf } from '../apps/public.ts'
import { projectConnection } from './tables.ts'

/**
 * The company's published apps that read a connection (card of step C, U4): the app's Projeto
 * holds the connection and its published version declares the connection's connector.
 */
export async function appsReading(tx: ReadTx, companyId: CompanyId): Promise<AppReading[]> {
  const held = await tx
    .select({
      projectId: projectConnection.projectId,
      connectionId: projectConnection.connectionId,
      connector: projectConnection.connectorId,
    })
    .from(projectConnection)
    .where(eq(projectConnection.companyId, companyId))
  const reading: AppReading[] = []
  for (const one of await publishedAppsOf(tx, companyId)) {
    const declared = new Set((one.version.connectors ?? []).map((each) => each.connector))
    const connectionIds = held
      .filter((row) => row.projectId === one.projectId && declared.has(row.connector))
      .map((row) => ConnectionId.parse(row.connectionId))
    if (connectionIds.length > 0)
      reading.push({ projectId: one.projectId, name: one.name, connectionIds })
  }
  return reading
}

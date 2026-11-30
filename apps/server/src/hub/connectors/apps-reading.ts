import type { AppReading, CompanyId } from '@conexus/hub-api'
import { ConnectionId } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import { publishedAppsOf } from '../apps/public.ts'
import { answererOf } from '../identity/public.ts'
import { projectConnection } from './tables.ts'

/**
 * The company's published apps that read a connection (card of step C, U4): someone answers for
 * the app, its Projeto holds the connection and its version declares the connection's connector.
 * An app nobody answers for reads nothing, so it is not listed.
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
    if ((await answererOf(tx, companyId, one.publishedBy)) === undefined) continue
    const declared = new Set((one.version.connectors ?? []).map((each) => each.connector))
    const connectionIds = held
      .filter((row) => row.projectId === one.projectId && declared.has(row.connector))
      .map((row) => ConnectionId.parse(row.connectionId))
    if (connectionIds.length > 0)
      reading.push({ projectId: one.projectId, name: one.name, connectionIds })
  }
  return reading
}

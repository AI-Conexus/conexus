import type { CompanyId, ConnectionId, NoticedConnection } from '@conexus/contracts'
import { ConnectionSlug } from '@conexus/contracts'
import { and, eq, inArray } from 'drizzle-orm'
import type { ReadTx } from '../../infra/database/database.ts'
import { connection } from './schema.ts'

/** Each of the company's connections `ids` names, as a bell notice names and opens it. */
export async function noticedConnections(
  tx: ReadTx,
  companyId: CompanyId,
  ids: readonly ConnectionId[],
): Promise<ReadonlyMap<string, NoticedConnection>> {
  if (ids.length === 0) return new Map()
  const rows = await tx
    .select({ id: connection.id, name: connection.name, slug: connection.slug })
    .from(connection)
    .where(and(eq(connection.companyId, companyId), inArray(connection.id, [...ids])))
  return new Map(
    rows.map((row) => [row.id, { slug: ConnectionSlug.parse(row.slug), name: row.name }]),
  )
}

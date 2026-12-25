import type { CompanyId, ConnectionId, SourceTableId } from '@conexus/hub-api'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { connection, discoveredTable } from './tables.ts'

/** A table a discovery read: `source` null when its name does not fit the id (finding 6). */
export type Discovered = Readonly<{
  schema: string
  table: string
  source: SourceTableId | null
  key: readonly string[]
}>

export type DiscoveryEnd =
  | Readonly<{ kind: 'COMPLETE'; tables: readonly Discovered[] }>
  | Readonly<{ kind: 'ERROR' }>

/** A statement takes 65,535 parameters and a table uses six, so a large database is inserted in parts. */
const INSERT_CHUNK = 1_000

/**
 * A discovery round's end on the connection (criteria 19 to 21): a good one replaces the tables and
 * makes it work, a refused one keeps them and leaves it not working. One whose round began before
 * the connection was linked again says nothing about the new login, and one that ends on a
 * connection being disconnected says nothing at all.
 */
export async function saveDiscovery(
  tx: CommandTx,
  at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId; startedAt: Date }>,
  end: DiscoveryEnd,
): Promise<'SAVED' | 'STALE'> {
  const [row] = await tx
    .select({ linkedAt: connection.linkedAt, state: connection.state })
    .from(connection)
    .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId)))
    .for('update')
  if (row === undefined || row.state === 'REMOVING' || row.linkedAt > at.startedAt) return 'STALE'
  if (end.kind === 'COMPLETE') {
    await tx.delete(discoveredTable).where(eq(discoveredTable.connectionId, at.connectionId))
    for (let from = 0; from < end.tables.length; from += INSERT_CHUNK)
      await tx.insert(discoveredTable).values(
        end.tables.slice(from, from + INSERT_CHUNK).map(({ schema, table, source, key }) => ({
          connectionId: at.connectionId,
          companyId: at.companyId,
          source: source ?? JSON.stringify([schema, table]),
          label: `${schema}.${table}`,
          copyable: source !== null,
          key: [...key],
        })),
      )
  }
  await tx
    .update(connection)
    .set({
      state: end.kind === 'COMPLETE' ? 'ACTIVE' : 'NEW',
      testedAt: sql`statement_timestamp()`,
    })
    .where(eq(connection.id, at.connectionId))
  return 'SAVED'
}

export function discoveredOf(tx: ReadTx, connectionId: ConnectionId) {
  return tx
    .select()
    .from(discoveredTable)
    .where(eq(discoveredTable.connectionId, connectionId))
    .orderBy(asc(discoveredTable.label))
}

/** The label of every table a company's discoveries found, by `connection:source`. */
export async function discoveredLabels(tx: ReadTx, companyId: CompanyId) {
  const rows = await tx
    .select()
    .from(discoveredTable)
    .where(eq(discoveredTable.companyId, companyId))
  const labels = new Map(rows.map((row) => [`${row.connectionId}:${row.source}`, row.label]))
  return ({ connectionId, source }: Readonly<{ connectionId: ConnectionId; source: string }>) => {
    const label = labels.get(`${connectionId}:${source}`)
    return label === undefined ? null : { 'pt-BR': label, en: label }
  }
}

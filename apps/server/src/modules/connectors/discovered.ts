import type { CompanyId, ConnectionId, SourceTableId } from '@conexus/contracts'
import { and, asc, eq } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../infra/database/database.ts'
import { acceptKeyIn } from './key-state.ts'
import { connection, discoveredTable } from './schema.ts'

/** A table a discovery read: `source` null when its name does not fit the id (finding 6). */
export type Discovered = Readonly<{
  schema: string
  table: string
  source: SourceTableId | null
  key: readonly string[]
}>

/** A statement takes 65,535 parameters and a table uses six, so a large database is inserted in parts. */
const INSERT_CHUNK = 1_000

/**
 * A discovery that ended well (criteria 19 to 21) replaces the tables and accepts the key; one that
 * failed keeps both, and a refused login reaches the connection from the round's close. One whose
 * round began before the connection was linked again says nothing about the new login, and one that
 * ends on a connection being disconnected says nothing at all.
 */
export async function saveDiscovery(
  tx: CommandTx,
  at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId; startedAt: Date }>,
  tables: readonly Discovered[],
): Promise<boolean> {
  const [row] = await tx
    .select({ linkedAt: connection.linkedAt, state: connection.state })
    .from(connection)
    .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId)))
    .for('update')
  if (row === undefined || row.state === 'REMOVING' || row.linkedAt > at.startedAt) return false
  await tx.delete(discoveredTable).where(eq(discoveredTable.connectionId, at.connectionId))
  for (let from = 0; from < tables.length; from += INSERT_CHUNK)
    await tx.insert(discoveredTable).values(
      tables.slice(from, from + INSERT_CHUNK).map(({ schema, table, source, key }) => ({
        connectionId: at.connectionId,
        companyId: at.companyId,
        source: source ?? JSON.stringify([schema, table]),
        label: `${schema}.${table}`,
        copyable: source !== null,
        key: [...key],
      })),
    )
  return acceptKeyIn(tx, at, { startedAt: at.startedAt })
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

import type { NoticedConnection, NoticedTable } from '@conexus/contracts'
import { NotificationRow } from '@conexus/contracts'
import type { notification } from './tables.ts'

type Stored = typeof notification.$inferSelect

/** Where what a page of notices is about opens: each model's table (none: it left) and each connection. */
export type Noticed = Readonly<{
  tables: ReadonlyMap<string, NoticedTable>
  connections: ReadonlyMap<string, NoticedConnection>
}>

/** One stored notification as the bell reads it. */
export function rowOf(row: Stored, noticed: Noticed): NotificationRow {
  const about =
    row.connectionId === null
      ? { table: noticed.tables.get(row.modelName ?? '') ?? null }
      : { connection: noticed.connections.get(row.connectionId) }
  return NotificationRow.parse({
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    read: row.readAt !== null,
    kind: row.kind,
    ...about,
  })
}

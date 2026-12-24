import type { NoticedTable } from '@conexus/hub-api'
import { NotificationRow } from '@conexus/hub-api'
import type { notification } from './tables.ts'

type Stored = typeof notification.$inferSelect

/** One stored notification as the bell reads it; `tables` is where each model's table opens (null: it left). */
export function rowOf(row: Stored, tables: ReadonlyMap<string, NoticedTable>): NotificationRow {
  return NotificationRow.parse({
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    read: row.readAt !== null,
    kind: row.kind,
    table: tables.get(row.modelName) ?? null,
  })
}

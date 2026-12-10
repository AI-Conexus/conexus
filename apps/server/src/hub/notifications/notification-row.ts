import type { NoticedTable } from '@conexus/hub-api'
import { NotificationRow } from '@conexus/hub-api'
import type { notification } from './tables.ts'

type Stored = typeof notification.$inferSelect

/** One stored notification as the bell reads it, by its kind; `tables` is where the treatment ones open (null: the table left). */
export function rowOf(row: Stored, tables: ReadonlyMap<string, NoticedTable>): NotificationRow {
  const common = { id: row.id, createdAt: row.createdAt.toISOString(), read: row.readAt !== null }
  // Only a treatment notice names a model, which the check of the table keeps.
  const model = row.modelName
  if (model !== null)
    return NotificationRow.parse({ ...common, kind: row.kind, table: tables.get(model) ?? null })
  return NotificationRow.parse({
    ...common,
    kind: row.kind,
    automation: { id: row.automationId, name: row.automationName },
    projectId: row.projectId,
    conversationId: row.conversationId,
    code: row.failureCode,
  })
}

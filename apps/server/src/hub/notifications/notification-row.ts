import type { NoticedTable } from '@conexus/hub-api'
import { NotificationRow } from '@conexus/hub-api'
import { ModelName } from '../treatment/public.ts'
import type { notification } from './tables.ts'

type Stored = typeof notification.$inferSelect

/** The model a treatment notice names, which the check of its table keeps well formed; null for an automation's. */
export function modelOf(row: Stored): ModelName | null {
  return row.modelName === null ? null : ModelName.parse(row.modelName)
}

/** One stored notification as the bell reads it, by its kind; `tables` is where the treatment ones open (null: the table left). */
export function rowOf(row: Stored, tables: ReadonlyMap<string, NoticedTable>): NotificationRow {
  const common = { id: row.id, createdAt: row.createdAt.toISOString(), read: row.readAt !== null }
  const model = modelOf(row)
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

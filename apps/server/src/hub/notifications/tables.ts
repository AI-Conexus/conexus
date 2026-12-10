import { AutomationFailureCode, MODEL_NAME_PATTERN } from '@conexus/hub-api'
import type { AnyColumn } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import {
  check,
  foreignKey,
  index,
  pgSchema,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { SCOPE_ROLES, scoped } from '../../platform/database.ts'
import { policy } from '../identity/public.ts'
import { company, member } from '../identity/public-tables.ts'

/** An instant to the microsecond, as a whole number: a `Date` keeps milliseconds, a column keeps more. */
export function microsOf(column: AnyColumn) {
  return sql<string>`(extract(epoch from ${column}) * 1000000)::bigint`
}

export const notifications = pgSchema('notifications')

function listOf(codes: readonly string[]) {
  return sql.raw(codes.map((code) => `'${code}'`).join(', '))
}

const FAILURE_CODES = listOf(AutomationFailureCode.options)
// The two families of a notification, which the partial indexes and the checks tell apart by kind.
export const AUTOMATION_KINDS = sql`kind like 'AUTOMATION_%'`
export const TREATMENT_KINDS = sql`kind like 'TREATMENT_%'`
// A notification is its person's alone: the company's routes reach only their own rows.
const OWN = sql`company_id = ${scoped.companyId} and person_id = ${scoped.personId}`

/**
 * What the Hub tells a person: an automation's run ended (step 24.2, U2), or a treated table held or
 * came back (#1673, U7). An automation's run tells once, by `(company_id, run_id)`; a treatment run
 * tells each person once per model, so a repeated step tells nothing twice. The row leaves with its person or
 * its company by the foreign keys' cascade (data D17), so no release deletes it. `project_id` and
 * `automation_id` are only the place and the automation named, for the address (no foreign key:
 * the automation is Mastra's row, and a deleted Projeto or automation leaves its notification).
 */
export const notification = notifications.table(
  'notification',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    personId: text('person_id').notNull(),
    kind: text('kind').notNull(),
    automationId: text('automation_id'),
    automationName: text('automation_name'),
    modelName: text('model_name'),
    projectId: text('project_id'),
    conversationId: uuid('conversation_id'),
    failureCode: text('failure_code'),
    runId: text('run_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: 'notification_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'notification_member_fkey',
      columns: [table.companyId, table.personId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete('cascade'),
    check(
      'notification_kind',
      sql`${table.kind} in ('AUTOMATION_DONE', 'AUTOMATION_FAILED', 'AUTOMATION_PAUSED', 'TREATMENT_HELD', 'TREATMENT_BACK')`,
    ),
    // The automation's two columns belong to its kinds, the model's to the treatment's.
    check(
      'notification_automation',
      sql`(${AUTOMATION_KINDS}) = (${table.automationId} is not null and ${table.automationName} is not null) and (${TREATMENT_KINDS}) = (${table.automationId} is null and ${table.automationName} is null)`,
    ),
    check(
      'notification_treatment',
      sql`(${TREATMENT_KINDS}) = (${table.modelName} is not null and ${table.modelName} ~ ${sql.raw(`'${MODEL_NAME_PATTERN.source}'`)})
        and (${AUTOMATION_KINDS} or (${table.projectId} is null and ${table.conversationId} is null and ${table.failureCode} is null))`,
    ),
    // What each kind carries, as `NotificationRow` reads it: one bad row would fail the whole bell.
    check(
      'notification_done',
      sql`${table.kind} <> 'AUTOMATION_DONE' or (${table.conversationId} is not null and ${table.failureCode} is null)`,
    ),
    check(
      'notification_failed',
      sql`${table.kind} <> 'AUTOMATION_FAILED' or (${table.failureCode} is not null and ${table.failureCode} in (${FAILURE_CODES}))`,
    ),
    check(
      'notification_paused',
      sql`${table.kind} <> 'AUTOMATION_PAUSED' or (${table.conversationId} is null and ${table.failureCode} is null)`,
    ),
    uniqueIndex('notification_automation_run_key')
      .on(table.companyId, table.runId)
      .where(AUTOMATION_KINDS),
    uniqueIndex('notification_treatment_key')
      .on(table.companyId, table.runId, table.personId, table.modelName)
      .where(TREATMENT_KINDS),
    index('notification_person_created').on(
      table.companyId,
      table.personId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    policy(SCOPE_ROLES.COMPANY, 'all', OWN),
  ],
)

/** An e-mail that receives every failure of the company's copies (Configurações, Avisos). */
export const alertRecipient = notifications.table(
  'alert_recipient',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    email: text('email').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'alert_recipient_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    // One address once per company however it is cased, as `invitation_pending_email_key`.
    uniqueIndex('alert_recipient_key').on(table.companyId, sql`lower(${table.email})`),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)

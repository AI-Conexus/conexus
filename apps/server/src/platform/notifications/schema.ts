import { MODEL_NAME_PATTERN } from '@conexus/contracts'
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
import { SCOPE_ROLES, scoped } from '../../infra/database/database.ts'
import { connection } from '../../modules/connectors/public-schema.ts'
import { policy } from '../identity/index.ts'
import { company, member } from '../identity/public-schema.ts'

/** An instant to the microsecond, as a whole number: a `Date` keeps milliseconds, a column keeps more. */
export function microsOf(column: AnyColumn) {
  return sql<string>`(extract(epoch from ${column}) * 1000000)::bigint`
}

export const notifications = pgSchema('notifications')

// The database still holds the automations' rows and columns (data D6): every read keeps to these
// kinds, and no statement names those columns, until a later migration drops them.
export const TREATMENT_KINDS = sql`kind like 'TREATMENT_%'`
/** The notices the bell reads. */
export const BELL_KINDS = sql`(kind like 'TREATMENT_%' or kind = 'CONNECTION_REFUSED')`
// A notification is its person's alone: the company's routes reach only their own rows.
const OWN = sql`company_id = ${scoped.companyId} and person_id = ${scoped.personId}`

/**
 * What the Hub tells a person: a treated table held or came back (#1673, U7), or a connection
 * stopped working (#2424). A treatment run tells each person once per model, so a repeated step
 * tells nothing twice; a connection's notice is written only by the refusal that stopped it. The row
 * leaves with its person, its company or its connection by the foreign keys' cascade (data D17), so
 * no release deletes it.
 */
export const notification = notifications.table(
  'notification',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    personId: text('person_id').notNull(),
    kind: text('kind').notNull(),
    /** A treatment notice's; null on any other. */
    modelName: text('model_name'),
    /** A connection notice's; null on any other. */
    connectionId: uuid('connection_id'),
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
    foreignKey({
      name: 'notification_connection_fkey',
      columns: [table.companyId, table.connectionId],
      foreignColumns: [connection.companyId, connection.id],
    }).onDelete('cascade'),
    check(
      'notification_kind',
      sql`${table.kind} in ('TREATMENT_HELD', 'TREATMENT_BACK', 'CONNECTION_REFUSED')`,
    ),
    check(
      'notification_connection',
      sql`(${table.kind} like 'CONNECTION_%') = (${table.connectionId} is not null)`,
    ),
    check(
      'notification_treatment',
      sql`${table.modelName} ~ ${sql.raw(`'${MODEL_NAME_PATTERN.source}'`)}`,
    ),
    uniqueIndex('notification_treatment_key').on(
      table.companyId,
      table.runId,
      table.personId,
      table.modelName,
    ),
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

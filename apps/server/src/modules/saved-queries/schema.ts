import type { PersonId } from '@conexus/contracts'
import { QUERY_SQL_MAX, SAVED_QUERY_NAME_MAX } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  foreignKey,
  index,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { SCOPE_ROLES, scoped } from '../../infra/database/database.ts'
import { policy } from '../../platform/identity/index.ts'
import { company, member } from '../../platform/identity/public-schema.ts'

export const savedQueries = pgSchema('saved_queries')

// A saved query is written and deleted by its person alone; the company reads those it shared.
const OWN = sql`company_id = ${scoped.companyId} and person_id = ${scoped.personId}`
const OWN_OR_SHARED = sql`company_id = ${scoped.companyId} and (person_id = ${scoped.personId} or shared)`

/**
 * A query a person keeps by a name (#1703). Names may repeat and nothing rewrites a row. The row
 * leaves with its person or its company by the foreign keys' cascade (data D17).
 */
export const savedQuery = savedQueries.table(
  'saved_query',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    personId: text('person_id').$type<PersonId>().notNull(),
    name: text('name').notNull(),
    sql: text('sql').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    shared: boolean('shared').notNull().default(false),
  },
  (table) => [
    foreignKey({
      name: 'saved_query_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'saved_query_member_fkey',
      columns: [table.companyId, table.personId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete('cascade'),
    check(
      'saved_query_name',
      sql`char_length(${table.name}) between 1 and ${sql.raw(String(SAVED_QUERY_NAME_MAX))} and ${table.name} = btrim(${table.name})`,
    ),
    check(
      'saved_query_sql',
      sql`char_length(${table.sql}) between 1 and ${sql.raw(String(QUERY_SQL_MAX))}`,
    ),
    index('saved_query_person_newest').on(
      table.companyId,
      table.personId,
      table.createdAt.desc(),
      table.id.desc(),
    ),
    policy(SCOPE_ROLES.COMPANY, 'select', OWN_OR_SHARED),
    policy(SCOPE_ROLES.COMPANY, 'insert', OWN),
    policy(SCOPE_ROLES.COMPANY, 'delete', OWN),
  ],
)

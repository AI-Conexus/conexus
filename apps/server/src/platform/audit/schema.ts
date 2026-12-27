import { ADMIN_ACTOR_KINDS, ADMIN_ENTRY_KINDS } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import {
  check,
  foreignKey,
  index,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core'
import { SCOPE_ROLES, scoped } from '../../infra/database/database.ts'
import { ADMINISTRATOR, company, policy } from '../identity/public-schema.ts'

// The administration record's own schema: who changed people, access, connections and publication.
export const audit = pgSchema('audit')

const ACTOR_KINDS = sql.raw(ADMIN_ACTOR_KINDS.map((kind) => `'${kind}'`).join(', '))
const ENTRY_KINDS = sql.raw(ADMIN_ENTRY_KINDS.map((kind) => `'${kind}'`).join(', '))

/** One act of administration, with the names recorded at the time of the act. */
export const adminEntry = audit.table(
  'admin_entry',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
    // No foreign key to either person: the line outlives whoever leaves the company (data D17).
    actorId: text('actor_id').notNull(),
    actorName: text('actor_name').notNull(),
    actorKind: text('actor_kind', { enum: ADMIN_ACTOR_KINDS }).notNull(),
    kind: text('kind', { enum: ADMIN_ENTRY_KINDS }).notNull(),
    subjectPersonId: text('subject_person_id'),
    subjectName: text('subject_name'),
    detail: jsonb('detail').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'admin_entry_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    // The Registro's page, newest first, cut by the cursor (at, id).
    index('admin_entry_company_newest_idx').on(
      table.companyId,
      table.at.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    check('admin_entry_actor_kind', sql`${table.actorKind} in (${ACTOR_KINDS})`),
    check('admin_entry_kind', sql`${table.kind} in (${ENTRY_KINDS})`),
    check(
      'admin_entry_subject_name',
      sql`(${table.subjectName} is null) = (${table.subjectPersonId} is null)`,
    ),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
    policy(
      SCOPE_ROLES.OPERATOR,
      'insert',
      sql`${ADMINISTRATOR} and company_id = ${scoped.companyId}`,
    ),
  ],
)

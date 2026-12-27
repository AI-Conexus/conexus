import { sql } from 'drizzle-orm'
import { check, foreignKey, index, text, timestamp, unique, uuid } from 'drizzle-orm/pg-core'
import { SCOPE_ROLES, scoped } from '../../../infra/database/database.ts'
import { policy } from '../../../platform/identity/index.ts'
import { company, member } from '../../../platform/identity/public-schema.ts'
import { project, projects } from '../../../platform/projects/public-schema.ts'

// A person's conversation is theirs alone; a company scope with no person is the Hub's own work on
// the company, such as releasing the conversations of a Projeto, a person or the company.
const OWN = sql`company_id = ${scoped.companyId}
  and (person_id = ${scoped.personId} or ${scoped.personId} is null)`

/**
 * Who owns one harness conversation, whose id is the Mastra session's and thread's. The conversation
 * itself (messages, title, model, mode) is Mastra's; this row is the owner, the visibility and the
 * attempt's key. It leaves with its Projeto, its person or its company, after their release deleted
 * the thread (data D17).
 */
export const conversation = projects.table(
  'conversation',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    // Null for an agent that needs no Projeto; the builder always has one.
    projectId: text('project_id'),
    personId: text('person_id').notNull(),
    agent: text('agent').notNull(),
    visibility: text('visibility').notNull().default('private'),
    attemptKey: text('attempt_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    unique('conversation_attempt_key').on(table.companyId, table.personId, table.attemptKey),
    check('conversation_agent', sql`${table.agent} in ('builder')`),
    check(
      'conversation_builder_in_project',
      sql`${table.agent} <> 'builder' or ${table.projectId} is not null`,
    ),
    check('conversation_visibility', sql`${table.visibility} in ('private')`),
    // The composite keys cascade with the member and the Projeto, each of one company; a null
    // `project_id` confers nothing (MATCH SIMPLE), as a conversation without a Projeto needs.
    foreignKey({
      name: 'conversation_member_fkey',
      columns: [table.companyId, table.personId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'conversation_project_fkey',
      columns: [table.companyId, table.projectId],
      foreignColumns: [project.companyId, project.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'conversation_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    index('conversation_owner_idx').on(
      table.companyId,
      table.personId,
      table.projectId,
      table.createdAt,
    ),
    policy(SCOPE_ROLES.COMPANY, 'all', OWN),
  ],
)

import type { SQLWrapper } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgPolicy,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { SCOPE_ROLES, scoped } from '../../infra/database/database.ts'
import { ADMINISTRATOR, policy } from '../../platform/identity/index.ts'
import { member } from '../../platform/identity/public-schema.ts'

const { invitationId } = scoped

export const projects = pgSchema('projects')

// Both tables belong to a company, which identity owns, so company_id is only its id, with no
// foreign key between owners (data D17). The company's routes reach their own rows; the Central
// reads and deletes the rows of the one company it deletes, and writes none.
const OWN_COMPANY = sql`company_id = ${scoped.companyId}`
const OPERATOR_COMPANY = sql`${ADMINISTRATOR} and company_id = ${scoped.companyId}`
const HOSTS = 'hub_hosts'
const APP_PEOPLE = 'hub_app_people'

export const project = projects.table(
  'project',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id').notNull(),
    name: text('name').notNull(),
    attemptKey: text('attempt_key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    // The app's host label, `<name>--<nickname>`, stored at birth and never parsed (decision 0024).
    // Null only for a Project made by step 7's image after a rollback; step 9's contract fills it.
    hostLabel: text('host_label').unique('project_host_label_key'),
    // Set when its deletion starts: the Projeto is gone for every reader while its app's Workers,
    // schema and logins leave, and the rows go last (step 9).
    deletingSince: timestamp('deleting_since', { withTimezone: true }),
  },
  (table) => [
    check(
      'project_host_label_form',
      sql`${table.hostLabel} ~ '^[a-z0-9]+(-[a-z0-9]+)*--[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${table.hostLabel}) <= 63`,
    ),
    unique('project_company_id_attempt_key_key').on(table.companyId, table.attemptKey),
    // The key a row that belongs to a Projeto and its company points at (app_access).
    unique('project_company_id_id_key').on(table.companyId, table.id),
    uniqueIndex('project_company_name_key').on(
      table.companyId,
      sql`lower(${table.name} collate "und-x-icu")`,
    ),
    check('project_name_length', sql`char_length(${table.name}) BETWEEN 1 AND 100`),
    policy(SCOPE_ROLES.COMPANY, 'all', OWN_COMPANY),
    policy(SCOPE_ROLES.OPERATOR, 'select', OPERATOR_COMPANY),
    policy(SCOPE_ROLES.OPERATOR, 'delete', OPERATOR_COMPANY),
    // The function behind projectOfHost finds a host's Project before anyone knows its company
    // (migration app_grants); its role reads three columns and cannot log in.
    pgPolicy('hosts_select', { for: 'select', to: HOSTS, using: sql`true` }),
    // The function behind appsOfPerson reads the Projects of the rows it finds (migration app_grants).
    pgPolicy('app_people_select', { for: 'select', to: APP_PEOPLE, using: sql`true` }),
    // The acceptance of an app invitation checks that its Projeto is alive: the invitation's own.
    policy(
      SCOPE_ROLES.INVITATION,
      'select',
      sql`exists (select 1 from projects.app_invitation i where i.id = ${invitationId}
        and i.company_id = project.company_id and i.project_id = project.id)`,
    ),
  ],
)

/** A Projeto's name, read beside another subject's row that names it. */
export function projectNameColumn(projectId: SQLWrapper) {
  return sql<string>`(select ${project.name} from ${project} where ${project.id} = ${projectId})`
}

/** A member who is in this Projeto, and whether they created it. */
export const projectMember = projects.table(
  'project_member',
  {
    companyId: text('company_id').notNull(),
    projectId: text('project_id').notNull(),
    personId: text('person_id').notNull(),
    creator: boolean('creator').notNull().default(false),
    grantedAt: timestamp('granted_at', { withTimezone: true })
      .notNull()
      .default(sql`statement_timestamp()`),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.personId] }),
    foreignKey({
      name: 'project_member_company_id_project_id_fkey',
      columns: [table.companyId, table.projectId],
      foreignColumns: [project.companyId, project.id],
    }).onDelete('cascade'),
    // Leaving the company takes the person's rows.
    foreignKey({
      name: 'project_member_company_id_person_id_fkey',
      columns: [table.companyId, table.personId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete('cascade'),
    uniqueIndex('project_member_creator_key').on(table.projectId).where(sql`${table.creator}`),
    policy(SCOPE_ROLES.COMPANY, 'all', OWN_COMPANY),
  ],
)

/** A person on the list of this Projeto's published app, a member or not, with one role. */
export const appAccess = projects.table(
  'app_access',
  {
    companyId: text('company_id').notNull(),
    projectId: text('project_id').notNull(),
    // Neither person column is contained by the Projeto's owner, as app_session's is not (data D17):
    // revoking and deleting the Projeto take the rows.
    personId: text('person_id').notNull(),
    // NULL when the published version declared no role, or none was chosen; a role it stops
    // declaring stays, and admits as none.
    role: text('role'),
    // A member who used the app before its list decided who opens it holds every role, until a role
    // is chosen: only the migration writes true.
    everyRole: boolean('every_role').notNull().default(false),
    grantedAt: timestamp('granted_at', { withTimezone: true })
      .notNull()
      .default(sql`statement_timestamp()`),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.personId] }),
    check('app_access_every_role_check', sql`not ${table.everyRole} or ${table.role} is null`),
    // The row's company is the Projeto's, so no scope writes a row about another company's app.
    foreignKey({
      name: 'app_access_company_id_project_id_fkey',
      columns: [table.companyId, table.projectId],
      foreignColumns: [project.companyId, project.id],
    }).onDelete('cascade'),
    policy(SCOPE_ROLES.COMPANY, 'all', OWN_COMPANY),
    // The acceptance writes only the row its invitation names, for the person its address is.
    policy(
      SCOPE_ROLES.INVITATION,
      'insert',
      sql`exists (select 1 from projects.app_invitation i
        join auth."user" u on lower(u.email) = lower(i.email)
        where i.id = ${invitationId} and i.company_id = app_access.company_id
          and i.project_id = app_access.project_id and i.role is not distinct from app_access.role
          and u.id = app_access.person_id)`,
    ),
    // The acceptance reads the row it wrote, to answer a repeat with the same end.
    policy(
      SCOPE_ROLES.INVITATION,
      'select',
      sql`exists (select 1 from projects.app_invitation i
        join auth."user" u on lower(u.email) = lower(i.email)
        where i.id = ${invitationId} and i.project_id = app_access.project_id
          and u.id = app_access.person_id)`,
    ),
    // The function behind appsOfPerson reads the rows, as hosts_select does for the Projects.
    pgPolicy('app_people_select', { for: 'select', to: APP_PEOPLE, using: sql`true` }),
  ],
)

/**
 * An open or closed invitation to use a Projeto's app, for a person who is not a member. The link
 * reads it by its own id, as the invitation scope; the company's routes read the company's.
 * `inviter_id` points at no person, as `app_access.person_id` does (data D17).
 */
export const appInvitation = projects.table(
  'app_invitation',
  {
    id: text('id').primaryKey(),
    companyId: text('company_id').notNull(),
    projectId: text('project_id').notNull(),
    email: text('email').notNull(),
    role: text('role'),
    status: text('status').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    inviterId: text('inviter_id').notNull(),
    // The create's Idempotency-Key (code C37).
    attemptKey: text('attempt_key').notNull(),
    // When the provider answered the e-mail; NULL until then, so a replay sends it (C64).
    mailedAt: timestamp('mailed_at', { withTimezone: true }),
    revision: integer('revision').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'app_invitation_company_id_project_id_fkey',
      columns: [table.companyId, table.projectId],
      foreignColumns: [project.companyId, project.id],
    }).onDelete('cascade'),
    check(
      'app_invitation_status',
      sql`${table.status} in ('pending', 'accepted', 'rejected', 'canceled')`,
    ),
    unique('app_invitation_company_id_attempt_key_key').on(table.companyId, table.attemptKey),
    // One open invitation per company, address and Projeto: the second of two at once is refused.
    uniqueIndex('app_invitation_pending_key')
      .on(table.companyId, sql`lower(${table.email})`, table.projectId)
      .where(sql`${table.status} = 'pending'`),
    policy(SCOPE_ROLES.COMPANY, 'all', OWN_COMPANY),
    policy(SCOPE_ROLES.INVITATION, 'all', sql`id = ${invitationId}`),
  ],
)

// The company's one Neon project. `creating` holds the claim of whoever calls Neon, until
// `claimed_until`; `ready` says the project exists in Neon, not that it accepts a connection.
export const companyDatabase = projects.table(
  'company_database',
  {
    companyId: text('company_id').primaryKey(),
    state: text('state', { enum: ['creating', 'ready'] }).notNull(),
    neonProjectId: text('neon_project_id').unique('company_database_neon_project_id_key'),
    claimedUntil: timestamp('claimed_until', { withTimezone: true }),
    // The project's endpoint host, read once from Neon when its first app is sent: the dispatcher
    // reaches the database by it.
    host: text('host'),
  },
  (table) => [
    check('company_database_state', sql`${table.state} IN ('creating', 'ready')`),
    check(
      'company_database_ready_has_project',
      sql`(${table.state} = 'ready') = (${table.neonProjectId} IS NOT NULL)`,
    ),
    check(
      'company_database_creating_has_claim',
      sql`(${table.state} = 'creating') = (${table.claimedUntil} IS NOT NULL)`,
    ),
    policy(SCOPE_ROLES.COMPANY, 'all', OWN_COMPANY),
    policy(SCOPE_ROLES.OPERATOR, 'select', OPERATOR_COMPANY),
    policy(SCOPE_ROLES.OPERATOR, 'delete', OPERATOR_COMPANY),
  ],
)

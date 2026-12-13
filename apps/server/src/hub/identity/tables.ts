import type { SQL, SQLWrapper } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core'
import { scoped } from '../../platform/database.ts'

// The models of @better-auth/core 1.7.28 (db/get-tables) and of its organization() and admin()
// plugins: object keys are the library's field names.
export const auth = pgSchema('auth')

function instant(name: string) {
  return timestamp(name, { withTimezone: true })
}

const { personId } = scoped

/**
 * The operator's policies hold only for an installation administrator (security S11), answered by
 * the one function that reads auth.user as hub_administrators (migration
 * installation_administrator_check). Provisional until the founder's word.
 */
export const ADMINISTRATOR = sql`auth.is_installation_administrator(${personId})`

export const user = auth.table('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: instant('created_at').notNull().defaultNow(),
  updatedAt: instant('updated_at').notNull().defaultNow(),
  role: text('role'),
  banned: boolean('banned').default(false),
  banReason: text('ban_reason'),
  banExpires: instant('ban_expires'),
})

export const session = auth.table(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: instant('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: instant('created_at').notNull().defaultNow(),
    updatedAt: instant('updated_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    activeOrganizationId: text('active_organization_id'),
    activeTeamId: text('active_team_id'),
    impersonatedBy: text('impersonated_by'),
  },
  (table) => [index('session_user_id_idx').on(table.userId)],
)

export const account = auth.table(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: instant('access_token_expires_at'),
    refreshTokenExpiresAt: instant('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: instant('created_at').notNull().defaultNow(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [index('account_user_id_idx').on(table.userId)],
)

export const verification = auth.table(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: instant('expires_at').notNull(),
    createdAt: instant('created_at').notNull().defaultNow(),
    updatedAt: instant('updated_at').notNull().defaultNow(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
)

export const rateLimit = auth.table('rate_limit', {
  id: text('id').primaryKey(),
  key: text('key').notNull().unique(),
  count: integer('count').notNull(),
  lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
})

// The plugin's model "organization", named "company" by its own modelName option. The attempt key
// is the create's Idempotency-Key (code C37), and the slug is that key too. The nickname names the
// company in its apps' addresses: chosen once by its owner, unique across Conexus (decision 0024).
export const company = auth.table(
  'company',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    logo: text('logo'),
    metadata: text('metadata'),
    createdAt: instant('created_at').notNull(),
    attemptKey: text('attempt_key').notNull().unique(),
    deletingSince: instant('deleting_since'),
    nickname: text('nickname').unique('company_nickname_key'),
  },
  (table) => [
    check(
      'company_nickname_form',
      sql`${table.nickname} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(${table.nickname}) BETWEEN 3 AND 30`,
    ),
  ],
)

export const member = auth.table(
  'member',
  {
    id: text('id').primaryKey(),
    organizationId: text('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'restrict' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    role: text('role').notNull(),
    createdAt: instant('created_at').notNull(),
    // What the person is in the company, in their own words (Alinhamento do Assistente, U8): the
    // Assistant's block says them, and the person or an administrator writes them through the Hub.
    jobTitle: text('job_title'),
    department: text('department'),
  },
  (table) => [
    check('member_job_title_length', sql`char_length(${table.jobTitle}) <= 80`),
    check('member_department_length', sql`char_length(${table.department}) <= 80`),
    unique('member_company_id_user_id_key').on(table.organizationId, table.userId),
    index('member_user_id_idx').on(table.userId),
  ],
)

// The company's groups, the organization plugin's teams. memberCount and membershipKey are columns
// the library itself writes (organization/adapter.mjs): without them it cannot add or remove anyone.
export const team = auth.table(
  'team',
  {
    id: text('id').primaryKey(),
    organizationId: text('company_id')
      .notNull()
      // Cascade: the adapter's deleteOrganization removes members and invitations, never teams.
      .references(() => company.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    memberCount: integer('member_count').notNull().default(0),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at'),
  },
  (table) => [unique('team_company_id_id_key').on(table.organizationId, table.id)],
)

export const teamMember = auth.table(
  'team_member',
  {
    id: text('id').primaryKey(),
    teamId: text('team_id')
      .notNull()
      .references(() => team.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    // The library's hash of group and person, by which it finds the row and keeps one per pair.
    membershipKey: text('membership_key').unique('team_member_membership_key_key'),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [
    index('team_member_team_id_idx').on(table.teamId),
    index('team_member_user_id_idx').on(table.userId),
  ],
)

/**
 * The name of a person while they are a member of the company, read beside another subject's row:
 * one who has left is no longer named.
 */
export function memberNameColumn(companyId: SQLWrapper, personId: SQLWrapper) {
  // Nested, so a select from one table keeps every column qualified: Drizzle strips the table only
  // from a selected field's own columns, and a bare "company_id" here would name auth.member's.
  const named = sql`(select ${user.name} from ${member}
    join ${user} on ${user.id} = ${member.userId}
    where ${member.organizationId} = ${companyId} and ${member.userId} = ${personId})`
  return sql<string | null>`${named}`
}

export function personNameColumn(personId: SQLWrapper): SQL<string | null> {
  const named = sql`(select ${user.name} from ${user} where ${user.id} = ${personId})`
  return sql<string | null>`${named}`
}

export const invitation = auth.table(
  'invitation',
  {
    id: text('id').primaryKey(),
    organizationId: text('company_id')
      .notNull()
      .references(() => company.id, { onDelete: 'restrict' }),
    email: text('email').notNull(),
    role: text('role'),
    status: text('status').notNull(),
    expiresAt: instant('expires_at').notNull(),
    createdAt: instant('created_at').notNull(),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    // The groups the invitation puts the person in, one string the library joins by commas.
    teamId: text('team_id'),
    // Only the Central's owner invitation carries one; a member's, written by the library, has none.
    attemptKey: text('attempt_key'),
    // When the provider answered the invitation's e-mail; NULL until then, so a replay sends it (C64).
    mailedAt: instant('mailed_at'),
    revision: integer('revision').notNull().default(0),
    supersededAt: instant('superseded_at'),
    replaces: jsonb('replaces'),
  },
  (table) => [
    // One open invitation per company and address: the plugin checks before it writes, so two
    // invitations at once would both pass without this index.
    uniqueIndex('invitation_pending_email_key')
      .on(table.organizationId, sql`lower(${table.email})`)
      .where(sql`${table.status} = 'pending'`),
    unique('invitation_company_id_attempt_key_key').on(table.organizationId, table.attemptKey),
    index('invitation_email_idx').on(table.email),
  ],
)

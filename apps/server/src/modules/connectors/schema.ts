import type { LocalizedText } from '@conexus/contracts'
import { CONNECTION_STATES, DATABASE_CONNECTIVITY_KINDS } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import {
  boolean,
  bytea,
  check,
  foreignKey,
  integer,
  jsonb,
  pgPolicy,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { SCOPE_ROLES, scoped } from '../../infra/database/database.ts'
import { policy } from '../../platform/identity/index.ts'
import { company, member } from '../../platform/identity/public-schema.ts'
import { project } from '../../platform/projects/public-schema.ts'

// The connectors' own schema in the Hub's database (data D1). A connection belongs to a company and
// leaves with it; its credential is sealed, and only connectors.sealed_of reads it (Grant A, as builder).
export const connectors = pgSchema('connectors')

const STATES = sql.raw(CONNECTION_STATES.map((state) => `'${state}'`).join(', '))

function instant(name: string) {
  return timestamp(name, { withTimezone: true })
}

/** A company's account in an outside system (founder, C1): as many per connector as it links, each by its name (founder, 2026-10-29), sealed (S32). */
export const connection = connectors.table(
  'connection',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    connectorId: text('connector_id').notNull(),
    // The name the company gives at Ligar ("Matriz"), stored as typed: what tells two connections
    // of a connector apart.
    name: text('name').notNull(),
    // The connection's name in the company's addresses, minted at Ligar and fixed (#2136). The
    // default is for an image that does not write it, so a roll back still links.
    slug: text('slug').notNull().default(sql`gen_random_uuid()::text`),
    // The kit's version at linking (founder, L1): a grant compares it from step 20.
    connectorVersion: text('connector_version').notNull(),
    state: text('state', { enum: CONNECTION_STATES }).notNull(),
    sealed: bytea('sealed').notNull(),
    keyId: text('key_id').notNull(),
    // No foreign key to the person, as model_account.linked_by: who linked may leave the company
    // and the connection stays, because it is the company's (C1).
    linkedBy: text('linked_by').notNull(),
    linkedAt: instant('linked_at').notNull(),
    testedAt: instant('tested_at'),
    // No foreign key, as linked_by.
    testedBy: text('tested_by'),
    // The login's first refusal of this key; null for one refused before this column.
    refusedAt: instant('refused_at'),
    // Written and read by nothing since Testar became one check (founder, 2026-10-30): a later
    // migration drops it, once no running image reads it (data D6).
    lastTest: jsonb('last_test'),
    // What the Builder proved about this company's system (founder, J1): names and codes, never
    // values. Not a seal write: it does not bump `revision`.
    notes: jsonb('notes').notNull().default(sql`'{}'::jsonb`),
    // The creation's Idempotency-Key (code C37).
    attemptKey: text('attempt_key').notNull(),
    // Bumped by every write of `sealed` that other writers must notice: a refresh stores only on
    // the revision it read, and Conectar de novo raises it (code C38).
    revision: integer('revision').notNull().default(0),
    // The lease of an OAuth key's refresh: one refresh at a time (security S34, data D25).
    refreshUntil: instant('refresh_until'),
    // The provider's account id (AccountRef) and its name as the provider shows it; both null for a
    // connector whose account is `none`.
    accountRef: text('account_ref'),
    accountLabel: text('account_label'),
  },
  (table) => [
    foreignKey({
      name: 'connection_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    // A company links as many accounts of a connector as it wants, each under a name that is
    // unique whatever its case, as the Projects' (data D33: REINDEX when the ICU major changes).
    uniqueIndex('connection_name_key').on(
      table.companyId,
      table.connectorId,
      sql`lower(${table.name} collate "und-x-icu")`,
    ),
    unique('connection_attempt_key').on(table.companyId, table.attemptKey),
    unique('connection_slug_key').on(table.companyId, table.slug),
    check(
      'connection_slug',
      sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(${table.slug}) <= 40`,
    ),
    // The target of connection_sign_in's composite key: a row about a connection is the connection's
    // company's and connector's.
    unique('connection_company_connector_id_key').on(table.companyId, table.connectorId, table.id),
    // The target of data_grant's composite key.
    unique('connection_company_id_id_key').on(table.companyId, table.id),
    // The Hub trims before it writes; the database refuses what escapes (as model_account_label_length, 1 to 60).
    check(
      'connection_name',
      sql`char_length(${table.name}) BETWEEN 1 AND 60 AND ${table.name} = btrim(${table.name})`,
    ),
    check('connection_state', sql`${table.state} IN (${STATES})`),
    // One provider account is one connection, across companies: the index ignores the row policy,
    // and its 23505 does not say whose row it met.
    uniqueIndex('connection_account_key')
      .on(table.connectorId, table.accountRef)
      .where(sql`${table.accountRef} IS NOT NULL`),
    check(
      'connection_account',
      sql`(${table.accountRef} IS NULL) = (${table.accountLabel} IS NULL)
        AND (${table.accountLabel} IS NULL OR char_length(${table.accountLabel}) BETWEEN 1 AND 120)`,
    ),
    check(
      'connection_notes',
      sql`jsonb_typeof(${table.notes}) = 'object' AND octet_length(${table.notes}::text) <= 32768`,
    ),
    check('connection_connector_id', sql`${table.connectorId} ~ '^[a-z][a-z0-9-]{1,31}$'`),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
    pgPolicy('connection_seals_select', {
      for: 'select',
      to: 'hub_connection_seals',
      using: sql`true`,
    }),
  ],
)

/**
 * An OAuth authorization between its start and its return: the PKCE verifier, sealed, for the one
 * person who started it. It is spent once (security S22) and lives as long as the provider's code
 * (decision 0049). `connectionId` is set for Conectar de novo, with the connection's `revision` at
 * the start; `name` is set for a first link.
 */
export const connectionSignIn = connectors.table(
  'connection_sign_in',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    personId: text('person_id').notNull(),
    connectorId: text('connector_id').notNull(),
    connectionId: uuid('connection_id'),
    name: text('name'),
    connectionRevision: integer('connection_revision'),
    sealed: bytea('sealed').notNull(),
    keyId: text('key_id').notNull(),
    expiresAt: instant('expires_at').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'connection_sign_in_member_fkey',
      columns: [table.companyId, table.personId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete('cascade'),
    // The row's company and connector are the connection's, so no scope writes a row about another
    // company's connection (as app_access_company_id_project_id_fkey). MATCH SIMPLE: a first link
    // has no connection.
    foreignKey({
      name: 'connection_sign_in_company_id_connector_id_connection_id_fkey',
      columns: [table.companyId, table.connectorId, table.connectionId],
      foreignColumns: [connection.companyId, connection.connectorId, connection.id],
    }).onDelete('cascade'),
    check(
      'connection_sign_in_name',
      sql`${table.name} IS NULL OR (char_length(${table.name}) BETWEEN 1 AND 60 AND ${table.name} = btrim(${table.name}))`,
    ),
    check(
      'connection_sign_in_target',
      sql`(${table.connectionId} IS NULL) <> (${table.name} IS NULL)
        AND (${table.connectionId} IS NULL) = (${table.connectionRevision} IS NULL)`,
    ),
    policy(
      SCOPE_ROLES.COMPANY,
      'all',
      sql`company_id = ${scoped.companyId}
      and (person_id = ${scoped.personId} or ${scoped.personId} is null)`,
    ),
  ],
)

/** A Projeto may use a connection (founder, S1, T-A): to read, the whole connection; no ceiling. */
export const projectConnection = connectors.table(
  'project_connection',
  {
    projectId: text('project_id').notNull(),
    companyId: text('company_id').notNull(),
    connectorId: text('connector_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    // The connector's perProject is 'one', copied so the database holds one such grant per Projeto.
    exclusive: boolean('exclusive').notNull(),
    // No foreign key to the person, as connection.linked_by.
    grantedBy: text('granted_by').notNull(),
    grantedAt: instant('granted_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.projectId, table.connectionId] }),
    uniqueIndex('project_connection_one_key')
      .on(table.projectId, table.connectorId)
      .where(sql`${table.exclusive}`),
    // The row's company and connector are the connection's, and its company the Projeto's, so no
    // scope grants across companies (as connection_sign_in and app_access).
    foreignKey({
      name: 'project_connection_connection_fkey',
      columns: [table.companyId, table.connectorId, table.connectionId],
      foreignColumns: [connection.companyId, connection.connectorId, connection.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'project_connection_project_fkey',
      columns: [table.companyId, table.projectId],
      foreignColumns: [project.companyId, project.id],
    }).onDelete('cascade'),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)

export const connectionLink = connectors.table(
  'connection_link',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    connectorId: text('connector_id').notNull(),
    name: text('name').notNull(),
    secretHash: text('secret_hash').notNull(),
    asked: text('asked').array().notNull(),
    sealed: bytea('sealed'),
    keyId: text('key_id'),
    createdBy: text('created_by').notNull(),
    expiresAt: instant('expires_at').notNull(),
  },
  (table) => [
    foreignKey({
      name: 'connection_link_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    unique('connection_link_secret_hash_key').on(table.secretHash),
    check('connection_link_secret_hash', sql`${table.secretHash} ~ '^[0-9a-f]{64}$'`),
    check(
      'connection_link_name',
      sql`char_length(${table.name}) BETWEEN 1 AND 60 AND ${table.name} = btrim(${table.name})`,
    ),
    check('connection_link_connector_id', sql`${table.connectorId} ~ '^[a-z][a-z0-9-]{1,31}$'`),
    check('connection_link_asked', sql`cardinality(${table.asked}) >= 1`),
    check('connection_link_sealed', sql`(${table.sealed} IS NULL) = (${table.keyId} IS NULL)`),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
    pgPolicy('connection_link_links_select', {
      for: 'select',
      to: 'hub_links',
      using: sql`true`,
    }),
  ],
)

/** How a database connection is reached (decision 0092): written at Ligar, read by the round and by Desligar. The ids are Cloudflare's; no secret lives here. */
export const databaseConnectivity = connectors.table(
  'database_reach',
  {
    connectionId: uuid('connection_id').primaryKey(),
    companyId: text('company_id').notNull(),
    kind: text('kind', { enum: DATABASE_CONNECTIVITY_KINDS }).notNull(),
    hostname: text('hostname'),
    tunnelId: text('tunnel_id'),
    dnsRecordId: text('dns_record_id'),
    accessAppId: text('access_app_id'),
    accessPolicyId: text('access_policy_id'),
    serviceTokenId: text('service_token_id'),
  },
  (table) => [
    foreignKey({
      name: 'database_reach_connection_fkey',
      columns: [table.companyId, table.connectionId],
      foreignColumns: [connection.companyId, connection.id],
    }).onDelete('cascade'),
    check(
      'database_reach_kind',
      sql`(${table.kind} = 'DIRECT' AND num_nonnulls(${table.hostname}, ${table.tunnelId}, ${table.dnsRecordId}, ${table.accessAppId}, ${table.accessPolicyId}, ${table.serviceTokenId}) = 0)
        OR (${table.kind} = 'CLOUDFLARE' AND num_nonnulls(${table.hostname}, ${table.tunnelId}, ${table.dnsRecordId}, ${table.accessAppId}, ${table.accessPolicyId}, ${table.serviceTokenId}) = 6)`,
    ),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
    // Deleting a company removes each bridge and its row (F18).
    policy(SCOPE_ROLES.OPERATOR, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)

type StoredColumn = Readonly<{ name: string; type: string; description: string | null }>
type StoredNotServed = Readonly<{ reason: string; text: LocalizedText }>

/** The tables the last discovery of a database connection found (criterion 19); each discovery replaces the set. */
export const discoveredTable = connectors.table(
  'discovered_table',
  {
    connectionId: uuid('connection_id').notNull(),
    companyId: text('company_id').notNull(),
    // The id a copy asks the table by; a table whose name does not fit keeps its `schema.table`,
    // which no id can be, so it is listed and never marked (finding 6).
    source: text('source').notNull(),
    label: text('label').notNull(),
    copyable: boolean('copyable').notNull(),
    key: text('key').array().notNull(),
    // A kit connector's table as the last reading of the source's dictionary found it (card #2423);
    // a database's discovery leaves these null. No columns: the source has no such table.
    columns: jsonb('columns').$type<StoredColumn[]>(),
    readAt: timestamp('read_at', { withTimezone: true }),
    /** Why the copy cannot read the source at all, on every row of the connection, or null. */
    notServed: jsonb('not_served').$type<StoredNotServed>(),
  },
  (table) => [
    primaryKey({ columns: [table.connectionId, table.source] }),
    foreignKey({
      name: 'discovered_table_connection_fkey',
      columns: [table.companyId, table.connectionId],
      foreignColumns: [connection.companyId, connection.id],
    }).onDelete('cascade'),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)

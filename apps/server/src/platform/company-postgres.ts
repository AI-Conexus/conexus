import { createHash } from 'node:crypto'
import type { Manifest, Row, Statement } from '@conexus/app-contract'
import { APP_CALL_LIMITS } from '@conexus/app-contract'
import type { AppLogins, ProjectId } from '@conexus/hub-api'
import {
  appCheckLogin,
  appLogin,
  appLoginPassword,
  dataSchema,
  publishLogin,
} from '@conexus/hub-api'
import { NeonDbError, neon, neonConfig, types } from '@neondatabase/serverless'
import type { AppReadAnswer } from './app-read.ts'
import { ensureReadLogin, readAddress, readApp, readGrants, readSettings } from './app-read.ts'
import type { AppIds, Context, SqlAnswer, SqlRead, SqlTransport } from './app-sql.ts'
import {
  existingRoles,
  LEDGER,
  missingLogins,
  NAME_TAKEN,
  namesFree,
  publishedPlace,
  quoted,
  REPLY_CAP_BYTES,
  retriedOnce,
} from './app-sql.ts'
import { cappedText } from './capped-text.ts'
import type { AppLoginKey } from './config-apps.ts'
import { DatabaseUrl } from './database.ts'
import { OUTCOME_AFTER, OUTCOME_BEFORE } from './migration-outcome.ts'
import type { RuleBreak } from './migration-rule.ts'
import { ruleBreak } from './migration-rule.ts'
import { NEON_CALL_BUDGET_MS } from './neon.ts'

export type { AppRead, AppReadAnswer } from './app-read.ts'
export type { ReadResult, SqlAnswer, SqlRead, SqlTransport } from './app-sql.ts'

// Classes 08 and 57P0: the connection or the server went away, and the commit may have happened.
const CONNECTION_LOST = /^(08|57P0)/

/**
 * A SQLSTATE refuses with the names it carries and the message PostgreSQL gave; none, or a lost
 * connection, is silence. Never `detail` nor `hint`, which hold values (code C52, security S40).
 */
export function answerOf(
  error:
    | Readonly<{
        name?: string
        code?: string
        table?: string
        column?: string
        constraint?: string
        message?: string
      }>
    | undefined,
): SqlAnswer {
  const code = error?.code
  if (code === undefined || CONNECTION_LOST.test(code))
    return { kind: 'NO_ANSWER', cause: code ?? error?.name }
  const { table, column, constraint, message } = error ?? {}
  return { kind: 'REFUSED', code, table, column, constraint, message }
}

/** The class of whatever was thrown: enough to say what went silent, never its message. */
export function errorName(error: unknown): string {
  return error instanceof Error ? error.name : typeof error
}

/** What `cappedFetch` throws: the SDK wraps it in a `NeonDbError` as its `sourceError`. */
class ReplyTooLarge extends Error {}

/** Neon's reply read only up to the cap; past it the call fails, as silence unless it is a read. */
async function cappedFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const response = await fetch(input, init)
  const text = await cappedText(response.body, REPLY_CAP_BYTES)
  if (text === undefined) throw new ReplyTooLarge('a Neon reply passed the size cap')
  const type = response.headers.get('content-type') ?? 'application/json'
  return new Response(text, { status: response.status, headers: { 'content-type': type } })
}

// The SDK reads a reply whole, and takes its own fetch only for the whole process.
neonConfig.fetchFunction = cappedFetch

// The driver's names for the types an app's columns commonly have, as PostgreSQL writes them.
const POSTGRES_NAME: Readonly<Record<string, string>> = {
  INT2: 'smallint',
  INT4: 'integer',
  INT8: 'bigint',
  BOOL: 'boolean',
  FLOAT4: 'real',
  FLOAT8: 'double precision',
  VARCHAR: 'character varying',
  BPCHAR: 'character',
  TIMESTAMP: 'timestamp without time zone',
  TIMESTAMPTZ: 'timestamp with time zone',
}
const BUILTIN_NAME = new Map(Object.entries(types.builtins).map(([name, oid]) => [oid, name]))

/** The name of a column's type from its OID, read from the driver's own map; an OID outside it is `oid <n>`. */
export function columnTypeName(typeId: number): string {
  const name = BUILTIN_NAME.get(typeId)
  if (name === undefined) return `oid ${typeId}`
  return POSTGRES_NAME[name] ?? name.toLowerCase()
}

/** The program's transport: Neon's HTTP proxy, one request per transaction (decision 0043). */
export function neonTransport(
  url: DatabaseUrl,
  statements: readonly Statement[],
  signal: AbortSignal,
): Promise<SqlAnswer>
export function neonTransport(
  url: DatabaseUrl,
  statements: readonly Statement[],
  signal: AbortSignal,
  options: Readonly<{ readOnly: true }>,
): Promise<Exclude<SqlAnswer, { kind: 'DONE' }> | SqlRead>
export async function neonTransport(
  url: DatabaseUrl,
  statements: readonly Statement[],
  signal: AbortSignal,
  options?: Readonly<{ readOnly: true }>,
): Promise<SqlAnswer | SqlRead> {
  try {
    const sql = neon(url.reveal(), { fetchOptions: { signal } })
    const queries = statements.map(({ text, values }) => sql.query(text, [...(values ?? [])]))
    if (options?.readOnly) {
      // Rows as arrays with the result's own fields: two columns of one name stay two, an empty read keeps its columns.
      const mode = { ...options, arrayMode: true, fullResults: true } as const
      const results = await sql.transaction(queries, mode)
      return {
        kind: 'READ',
        results: results.map(({ fields, rows }) => ({
          columns: fields.map(({ name, dataTypeID }) => ({ name, typeId: dataTypeID })),
          rows,
        })),
      }
    }
    const value: Row[][] = await sql.transaction(queries)
    return { kind: 'DONE', value }
  } catch (error) {
    if (error instanceof NeonDbError && error.sourceError instanceof ReplyTooLarge)
      return options?.readOnly ? { kind: 'TOO_LARGE' } : { kind: 'NO_ANSWER' }
    return answerOf(error instanceof NeonDbError ? error : { name: errorName(error) })
  }
}

type AppMigration = Manifest['migrations'][number]
type MigrateAnswer =
  | { kind: 'DONE'; applied: number }
  | { kind: 'CHANGED'; id: string }
  | { kind: 'NAME_TAKEN'; alias: string }
  | { kind: 'REFUSED_BY_RULE'; rule: RuleBreak }
  | Extract<SqlAnswer, { kind: 'REFUSED' | 'NO_ANSWER' | 'TOO_LARGE' }>

type SettleAnswer =
  | { kind: 'DONE'; dropped: number }
  | { kind: 'NAME_TAKEN'; alias: string }
  | Extract<SqlAnswer, { kind: 'REFUSED' | 'NO_ANSWER' | 'TOO_LARGE' }>

export type CompanyPostgres = {
  ensureApp(owner: DatabaseUrl, app: AppIds): Promise<SqlAnswer>
  /** The read login of an app made before it existed, or whose creation a cut left (step 24.3, U3). */
  ensureReadLogin(owner: DatabaseUrl, app: AppIds): Promise<SqlAnswer>
  /** The statements as the read login, in one read-only transaction, whose address `readAddress` gives: the Hub never needs the company. */
  readApp(
    read: DatabaseUrl,
    statements: readonly Statement[],
    signal: AbortSignal,
  ): Promise<AppReadAnswer>
  /** The read login's address on the company's host, its password derived here and never kept. */
  readAddress(host: string, projectId: ProjectId): Promise<DatabaseUrl>
  /** The conference's schema emptied: dropped and made again in one transaction, logins made. */
  resetCheck(owner: DatabaseUrl, app: AppIds): Promise<SqlAnswer>
  /**
   * In the schema of `logins`: the Prévia's (`appLogin`) or the conference's (`appCheckLogin`).
   * A migration that makes a table of one of the `aliases` is not kept.
   */
  migrate(
    owner: DatabaseUrl,
    logins: AppLogins,
    migrations: readonly AppMigration[],
    aliases: readonly string[],
  ): Promise<MigrateAnswer>
  /**
   * The published data cut to `aliases`, in one transaction, which first refuses an alias that a
   * table of the app's or the conference's schema holds.
   */
  settleData(owner: DatabaseUrl, app: AppIds, aliases: readonly string[]): Promise<SettleAnswer>
  /** The app's schema and logins, the conference's and the published data; the publisher stays. */
  dropApp(owner: DatabaseUrl, projectId: ProjectId): Promise<SqlAnswer>
}

/** The SHA-256 of a migration's statements, which the ledger keeps (decision 0046). */
function migrationDigest(migration: AppMigration): string {
  return createHash('sha256').update(JSON.stringify(migration.statements)).digest('hex')
}

function appliedOf(row: Row) {
  return { id: String(row.id), sha256: String(row.sha256) }
}

/** The address of one of the app's logins, its password derived for this act alone. */
async function asLogin(context: Context, owner: DatabaseUrl, login: string): Promise<DatabaseUrl> {
  const url = new URL(owner.reveal())
  url.username = login
  url.password = await appLoginPassword({ key: context.key, login })
  return DatabaseUrl.parse(url.toString())
}

/**
 * The schema's statements: owned by the migration login, which the owner holds by SET alone and
 * never inherits; the ledger is made before the default grants, so the run login never reaches it.
 * Only the run login has the call's timeouts (decision 0047): on the migration login the
 * transaction timeout would cut a version's one migration transaction (decision 0046), so the
 * repair takes back the statement timeout step 9 gave it.
 */
function schemaStatements(
  logins: AppLogins,
  data: string,
  read: Readonly<{ settings: Statement[]; grants: Statement[] }>,
): Statement[] {
  const [s, run, migrate] = [logins.schema, logins.runLogin, logins.migrateLogin].map(quoted)
  return [
    { text: `GRANT ${migrate} TO CURRENT_USER WITH INHERIT FALSE, SET TRUE` },
    { text: `CREATE SCHEMA IF NOT EXISTS ${s} AUTHORIZATION ${migrate}` },
    { text: `ALTER ROLE ${run} SET search_path = ${s}, ${quoted(data)}` },
    { text: `ALTER ROLE ${migrate} SET search_path = ${s}` },
    { text: `ALTER ROLE ${run} SET statement_timeout = ${APP_CALL_LIMITS.statementTimeoutMs}` },
    { text: `ALTER ROLE ${run} SET transaction_timeout = ${APP_CALL_LIMITS.transactionTimeoutMs}` },
    { text: `ALTER ROLE ${migrate} RESET statement_timeout` },
    ...read.settings,
    { text: `SET LOCAL ROLE ${migrate}` },
    {
      text: `CREATE TABLE IF NOT EXISTS ${s}.${LEDGER} (id text PRIMARY KEY, sha256 text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT statement_timestamp())`,
    },
    { text: `GRANT USAGE ON SCHEMA ${s} TO ${run}` },
    {
      text: `ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${run}`,
    },
    { text: `ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} GRANT USAGE, SELECT ON SEQUENCES TO ${run}` },
    ...read.grants,
  ]
}

/**
 * The schema, the three logins and the published data's place, in one transaction; what a cut run
 * left is found, not made twice.
 */
async function ensureApp(context: Context, owner: DatabaseUrl, app: AppIds): Promise<SqlAnswer> {
  const signal = AbortSignal.timeout(NEON_CALL_BUDGET_MS)
  const logins = appLogin(app.projectId)
  const { runLogin, migrateLogin, readLogin } = logins
  return retriedOnce(async () => {
    const wanted = [migrateLogin, runLogin, readLogin, publishLogin(app.companyId)]
    const created = await missingLogins(context, owner, wanted, signal)
    if (!Array.isArray(created)) return created
    const read = { settings: readSettings(app.projectId), grants: readGrants(app.projectId) }
    const made = schemaStatements(logins, dataSchema(app.projectId), read)
    const access = { readers: [runLogin, readLogin], makers: [migrateLogin] }
    const place = publishedPlace(owner, app, access)
    return context.transport(owner, [...created, ...made, ...place], signal)
  })
}

/** Drops the schema as its owner, the migration login, which the server's owner holds by SET. */
function schemaDropped(logins: AppLogins): Statement[] {
  return [
    { text: `SET LOCAL ROLE ${quoted(logins.migrateLogin)}` },
    { text: `DROP SCHEMA IF EXISTS ${quoted(logins.schema)} CASCADE` },
    { text: 'RESET ROLE' },
  ]
}

/**
 * The conference's schema empty, in one transaction: its two logins made when missing and held by
 * the owner, so the drop can run as the migration login, then the schema made again without the
 * read login's statements, since no agent reads it, and the published data given to its logins.
 */
async function resetCheck(context: Context, owner: DatabaseUrl, app: AppIds): Promise<SqlAnswer> {
  const signal = AbortSignal.timeout(NEON_CALL_BUDGET_MS)
  const logins = appCheckLogin(app.projectId)
  return retriedOnce(async () => {
    const wanted = [logins.migrateLogin, logins.runLogin, publishLogin(app.companyId)]
    const created = await missingLogins(context, owner, wanted, signal)
    if (!Array.isArray(created)) return created
    const held = `GRANT ${quoted(logins.migrateLogin)} TO CURRENT_USER WITH INHERIT FALSE, SET TRUE`
    const made = schemaStatements(logins, dataSchema(app.projectId), { settings: [], grants: [] })
    const access = { readers: [logins.runLogin], makers: [logins.migrateLogin] }
    const place = publishedPlace(owner, app, access)
    return context.transport(
      owner,
      [...created, { text: held }, ...schemaDropped(logins), ...made, ...place],
      signal,
    )
  })
}

/**
 * Every pending migration in one transaction with its ledger rows, as the migration login; an
 * applied one whose statements changed refuses them all (decision 0046). One the version does not
 * name is a later version's, kept when Voltar put an earlier one back: its tables stay as they are.
 * The transaction commits only if every value saved before is still there and the previous version
 * still reads and writes (B, 2026-10-27).
 */
async function migrate(
  context: Context,
  input: {
    owner: DatabaseUrl
    logins: AppLogins
    migrations: readonly AppMigration[]
    aliases: readonly string[]
  },
): Promise<MigrateAnswer> {
  const signal = AbortSignal.timeout(NEON_CALL_BUDGET_MS)
  const { schema, migrateLogin } = input.logins
  const ledger = `${quoted(schema)}.${LEDGER}`
  const url = await asLogin(context, input.owner, migrateLogin)
  const read = await context.transport(url, [{ text: `SELECT id, sha256 FROM ${ledger}` }], signal)
  if (read.kind !== 'DONE') return read
  const digests = new Map(input.migrations.map((one) => [one.id, migrationDigest(one)]))
  const applied = (read.value[0] ?? []).map(appliedOf)
  const changed = applied.find((row) => digests.has(row.id) && digests.get(row.id) !== row.sha256)
  if (changed !== undefined) return { kind: 'CHANGED', id: changed.id }
  const done = new Set(applied.map((row) => row.id))
  const pending = input.migrations.filter((one) => !done.has(one.id))
  if (pending.length === 0) return { kind: 'DONE', applied: 0 }
  // The outcome check cannot see what acts after the transaction: the fixed list refuses it first.
  const rule = ruleBreak(pending)
  if (rule !== undefined) return { kind: 'REFUSED_BY_RULE', rule }
  const ran = await context.transport(
    url,
    [
      OUTCOME_BEFORE,
      ...pending.flatMap((one) => [
        ...one.statements.map((text) => ({ text })),
        {
          text: `INSERT INTO ${ledger} (id, sha256) VALUES ($1, $2)`,
          values: [one.id, digests.get(one.id)],
        },
      ]),
      OUTCOME_AFTER,
      ...namesFree([schema], input.aliases),
    ],
    signal,
  )
  if (ran.kind === 'DONE') return { kind: 'DONE', applied: pending.length }
  return nameTaken(ran) ?? ran
}

/** The alias `namesFree` named when it refused the transaction. */
function nameTaken(answer: SqlAnswer) {
  return answer.kind === 'REFUSED' && answer.code === NAME_TAKEN
    ? ({ kind: 'NAME_TAKEN', alias: String(answer.table) } as const)
    : undefined
}

/**
 * Drops the published data no alias names, as the publisher, whose tables they are; the refusal of
 * a taken name comes before any drop.
 */
async function settleData(
  context: Context,
  owner: DatabaseUrl,
  app: AppIds,
  aliases: readonly string[],
): Promise<SettleAnswer> {
  const signal = AbortSignal.timeout(NEON_CALL_BUDGET_MS)
  const data = dataSchema(app.projectId)
  const schemas = [appLogin(app.projectId).schema, appCheckLogin(app.projectId).schema]
  const undeclared = `SELECT tablename FROM pg_tables WHERE schemaname = current_setting('conexus.data')
    AND NOT tablename = ANY (string_to_array(current_setting('conexus.aliases'), ','))`
  const statements: Statement[] = [
    ...namesFree(schemas, aliases),
    { text: `SELECT set_config('conexus.data', $1, true)`, values: [data] },
    { text: `SET LOCAL ROLE ${quoted(publishLogin(app.companyId))}` },
    { text: `SELECT count(*)::int AS dropped FROM (${undeclared}) AS gone` },
    {
      text: `DO $$
        DECLARE gone text;
        BEGIN
          FOR gone IN ${undeclared} LOOP
            EXECUTE format('DROP TABLE %I.%I', current_setting('conexus.data'), gone);
          END LOOP;
        END $$`,
    },
  ]
  const ran = await context.transport(owner, statements, signal)
  if (ran.kind !== 'DONE') return nameTaken(ran) ?? ran
  return { kind: 'DONE', dropped: Number(ran.value.at(-2)?.[0]?.dropped) }
}

/**
 * The published data, the app's schema and the conference's, each with every table, then their five
 * logins, whose database grants `DROP ROLE` would refuse; what is already gone is skipped.
 */
async function dropApp(
  context: Context,
  owner: DatabaseUrl,
  projectId: ProjectId,
): Promise<SqlAnswer> {
  const signal = AbortSignal.timeout(NEON_CALL_BUDGET_MS)
  const app = appLogin(projectId)
  const check = appCheckLogin(projectId)
  const owned = [app, check]
  const roles = await existingRoles(context, owner, [app.migrateLogin, check.migrateLogin], signal)
  if (roles.kind !== 'DONE') return roles
  const logins = [app.readLogin, ...owned.flatMap((one) => [one.runLogin, one.migrateLogin])]
  const database = quoted(new URL(owner.reveal()).pathname.slice(1))
  const made = owned.filter((one) => roles.names.has(one.migrateLogin))
  const makers = made.map((one) => quoted(one.migrateLogin)).join(', ')
  return context.transport(
    owner,
    [
      { text: `DROP SCHEMA IF EXISTS ${quoted(dataSchema(projectId))} CASCADE` },
      ...(made.length === 0
        ? []
        : [{ text: `REVOKE TEMPORARY ON DATABASE ${database} FROM ${makers}` }]),
      ...made.flatMap(schemaDropped),
      ...logins.map((login) => ({ text: `DROP ROLE IF EXISTS ${quoted(login)}` })),
    ],
    signal,
  )
}

/**
 * The apps' schemas and logins in a company's database, by SQL as its owner (decision 0043): each
 * act is one transaction, repeatable after a cut, and the app's logins' passwords are derived from
 * the key here, never kept.
 */
export function createCompanyPostgres(deps: {
  transport: SqlTransport
  appLoginKey: AppLoginKey
}): CompanyPostgres {
  const context: Context = { transport: deps.transport, key: deps.appLoginKey.reveal() }
  return Object.freeze({
    ensureApp: (owner, app) => ensureApp(context, owner, app),
    ensureReadLogin: (owner, app) => ensureReadLogin(context, owner, app),
    readApp: (read, statements, signal) => readApp(context, read, statements, signal),
    readAddress: (host, projectId) => readAddress(context, host, projectId),
    resetCheck: (owner, app) => resetCheck(context, owner, app),
    migrate: (owner, logins, migrations, aliases) =>
      migrate(context, { owner, logins, migrations, aliases }),
    settleData: (owner, app, aliases) => settleData(context, owner, app, aliases),
    dropApp: (owner, projectId) => dropApp(context, owner, projectId),
  })
}

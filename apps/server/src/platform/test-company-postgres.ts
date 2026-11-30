import { createHash, randomUUID } from 'node:crypto'
import type { Statement } from '@conexus/app-contract'
import type { ProjectId } from '@conexus/hub-api'
import { appLogin, appLoginPassword, dataSchema } from '@conexus/hub-api'
import pg from 'pg'
import type { ReadResult, SqlAnswer, SqlRead, SqlTransport } from './company-postgres.ts'
import { answerOf, createCompanyPostgres, errorName } from './company-postgres.ts'
import { readTestDatabase } from './config.ts'
import type { AppLoginKey } from './config-apps.ts'
import { DatabaseUrl } from './database.ts'
import { loadMigrationRule } from './migration-rule.ts'
import { withRoleLock } from './test-database.ts'
import type { Lifetime } from './test-database-admin.ts'
import { afterTheRest, asAdmin } from './test-database-admin.ts'
import { PREVIOUS_VERSION } from './test-migration-cases.ts'

// The test Hub's migrations read the fixed list as the Hub's start leaves it (`main.ts`).
await loadMigrationRule()

/**
 * The tests' transport (T19): one connection and one transaction per call, as Neon's HTTP proxy
 * runs it, on the test server's PostgreSQL.
 */
export function pgTransport(
  url: DatabaseUrl,
  statements: readonly Statement[],
  signal: AbortSignal,
): Promise<SqlAnswer>
export function pgTransport(
  url: DatabaseUrl,
  statements: readonly Statement[],
  signal: AbortSignal,
  options: Readonly<{ readOnly: true }>,
): Promise<Exclude<SqlAnswer, { kind: 'DONE' }> | SqlRead>
export async function pgTransport(
  url: DatabaseUrl,
  statements: readonly Statement[],
  signal: AbortSignal,
  options?: Readonly<{ readOnly: true }>,
): Promise<SqlAnswer | SqlRead> {
  const client = new pg.Client({ connectionString: url.reveal() })
  function abort() {
    void client.end()
  }
  signal.addEventListener('abort', abort)
  try {
    await client.connect()
    await client.query(options?.readOnly ? 'BEGIN READ ONLY' : 'BEGIN')
    const value = []
    const results: ReadResult[] = []
    for (const statement of statements) {
      const query = { text: statement.text, values: [...(statement.values ?? [])] }
      if (options?.readOnly) {
        // `queryMode` is node-postgres's own switch to the extended protocol, which refuses a second
        // command (42601); its types do not list it.
        const config = { ...query, queryMode: 'extended', rowMode: 'array' } as const
        const result = await client.query(config)
        results.push({
          columns: result.fields.map(({ name, dataTypeID }) => ({ name, typeId: dataTypeID })),
          rows: result.rows,
        })
      } else {
        value.push((await client.query(query)).rows)
      }
    }
    await client.query('COMMIT')
    return options?.readOnly ? { kind: 'READ', results } : { kind: 'DONE', value }
  } catch (error) {
    return answerOf(error instanceof pg.DatabaseError ? error : { name: errorName(error) })
  } finally {
    signal.removeEventListener('abort', abort)
    await client.end().catch(() => undefined)
  }
}

/** `pgTransport`, telling `onCall` of each call. */
export function countingTransport(onCall: () => void): SqlTransport {
  function counting(
    url: DatabaseUrl,
    statements: readonly Statement[],
    signal: AbortSignal,
  ): Promise<SqlAnswer>
  function counting(
    url: DatabaseUrl,
    statements: readonly Statement[],
    signal: AbortSignal,
    options: Readonly<{ readOnly: true }>,
  ): ReturnType<typeof pgTransport>
  function counting(
    url: DatabaseUrl,
    statements: readonly Statement[],
    signal: AbortSignal,
    options?: Readonly<{ readOnly: true }>,
  ) {
    onCall()
    return options === undefined
      ? pgTransport(url, statements, signal)
      : pgTransport(url, statements, signal, options)
  }
  return counting
}

/** What the transport answers when nothing listens at the address: silence, never a refusal. */
export function unreachableAnswer(): Promise<SqlAnswer> {
  const url = DatabaseUrl.parse('postgres://nobody:nothing@127.0.0.1:1/none')
  return pgTransport(url, [{ text: 'SELECT 1' }], AbortSignal.timeout(5000))
}

/**
 * A company's database on the test server, as Neon makes one: its owner may create logins but is
 * no superuser; the apps' logins go with it.
 */
export async function createCompanyDatabase(t: Lifetime): Promise<DatabaseUrl> {
  const serverUrl = readTestDatabase().ownerUrl
  const name = `conexus_company_${randomUUID().replaceAll('-', '')}`
  await asAdmin(serverUrl, (admin) => admin.query(`create database ${name}`))
  const url = new URL(serverUrl.reveal())
  url.pathname = `/${name}`
  const owner = DatabaseUrl.parse(url.toString())
  afterTheRest(t, async () => {
    const roles = await asAdmin(owner, (company) =>
      company.query(
        `select rolname from pg_roles where rolname ~ '^(app_.*_(run|migrate|read)|conexus_publish_.*)$'`,
      ),
    )
    await asAdmin(serverUrl, async (admin) => {
      await admin.query(`drop database ${name}`)
      await withRoleLock(async () => {
        for (const { rolname } of roles.rows) {
          // Logins belong to the whole server: one another test's database still uses stays for it.
          await admin
            .query(`drop role if exists "${String(rolname).replaceAll('"', '""')}"`)
            .catch((error: unknown) => {
              if (!(error instanceof pg.DatabaseError && error.code === '2BP01')) throw error
            })
        }
      })
    })
  })
  return owner
}

/** The tables of a Projeto's app in its company's database, and the migrations its ledger holds. */
export async function appTablesOf(owner: DatabaseUrl, projectId: ProjectId) {
  const { schema, migrateLogin } = appLogin(projectId)
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    const tables = await client.query(
      'select tablename from pg_tables where schemaname = $1 order by 1',
      [schema],
    )
    const names = tables.rows.map((row) => String(row.tablename))
    // The owner holds the migration login by SET alone: the ledger is that login's to read.
    if (names.includes('conexus_migration')) await client.query(`set role "${migrateLogin}"`)
    const ledger = names.includes('conexus_migration')
      ? await client.query(`select id from "${schema}".conexus_migration order by id`)
      : { rows: [] }
    return { tables: names, ledger: ledger.rows.map((row) => String(row.id)) }
  } finally {
    await client.end()
  }
}

/** As the migration login, which the owner holds by SET alone: the app's schema is its to read. */
async function asMigrateLogin<T>(
  owner: DatabaseUrl,
  projectId: ProjectId,
  act: (client: pg.Client) => Promise<T>,
) {
  const { schema, migrateLogin } = appLogin(projectId)
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    await client.query('begin')
    await client.query(`set local role "${migrateLogin}"`)
    await client.query(`set local search_path = "${schema}"`)
    const done = await act(client)
    await client.query('commit')
    return done
  } finally {
    await client.end()
  }
}

/** Everything the app's schema keeps: each table, the ledger included, with its rows in order. */
export function savedOf(owner: DatabaseUrl, projectId: ProjectId) {
  return asMigrateLogin(owner, projectId, async (client) => {
    const tables = await client.query(
      "select relname from pg_class where relnamespace = quote_ident(current_schema())::regnamespace and relkind = 'r' order by 1",
    )
    const saved: Record<string, unknown[]> = {}
    for (const { relname } of tables.rows) {
      const name = `"${String(relname).replaceAll('"', '""')}"`
      saved[relname] = (await client.query(`select * from ${name} order by 1`)).rows
    }
    return saved
  })
}

/** Applies a migration without the fixed list or the outcome check: its statements, its ledger row. */
export function plantApplied(
  owner: DatabaseUrl,
  projectId: ProjectId,
  migration: { id: string; statements: string[] },
) {
  const sha256 = createHash('sha256').update(JSON.stringify(migration.statements)).digest('hex')
  return asMigrateLogin(owner, projectId, async (client) => {
    for (const text of migration.statements) await client.query(text)
    await client.query('insert into conexus_migration (id, sha256) values ($1, $2)', [
      migration.id,
      sha256,
    ])
  })
}

/** The previous version's reads and writes as the run login, undone after: none refused. */
export async function previousVersionOf(
  owner: DatabaseUrl,
  projectId: ProjectId,
  appLoginKey: AppLoginKey,
): Promise<string> {
  const url = new URL(owner.reveal())
  url.username = appLogin(projectId).runLogin
  url.password = await appLoginPassword({ key: appLoginKey.reveal(), login: url.username })
  const client = new pg.Client({ connectionString: url.toString() })
  await client.connect()
  try {
    await client.query('begin')
    for (const text of PREVIOUS_VERSION) await client.query(text)
    return 'reads and writes'
  } catch (error) {
    return error instanceof pg.DatabaseError ? `refused ${error.code}: ${error.message}` : 'failed'
  } finally {
    await client.query('rollback').catch(() => undefined)
    await client.end()
  }
}

/** The app's logins the server still holds: none once its app is deleted (decision 0043). */
export async function appLoginsOf(owner: DatabaseUrl, projectId: ProjectId): Promise<string[]> {
  const { runLogin, migrateLogin, readLogin } = appLogin(projectId)
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    const roles = await client.query(
      'select rolname from pg_roles where rolname = any($1) order by 1',
      [[runLogin, migrateLogin, readLogin]],
    )
    return roles.rows.map((row) => String(row.rolname))
  } finally {
    await client.end()
  }
}

/** The app's own schema, and every other schema its run and read logins may use besides PostgreSQL's own. */
export async function schemasOfAppLogins(owner: DatabaseUrl, projectId: ProjectId) {
  const { schema, runLogin, readLogin } = appLogin(projectId)
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    const used = await client.query(
      `select r.rolname, array(select n.nspname::text from pg_namespace n
          where has_schema_privilege(r.oid, n.oid, 'USAGE')
            and n.nspname not in ('pg_catalog', 'information_schema') and n.nspname not like 'pg\\_%'
          order by 1) as schemas
        from pg_roles r where r.rolname = any($1) order by 1`,
      [[runLogin, readLogin]],
    )
    return {
      schema,
      logins: used.rows.map((row) => ({ login: row.rolname, schemas: row.schemas })),
    }
  } finally {
    await client.end()
  }
}

/** The timeouts each of the app's logins carries, from its own settings (decision 0047). */
export async function appLoginTimeoutsOf(owner: DatabaseUrl, projectId: ProjectId) {
  const { runLogin, migrateLogin } = appLogin(projectId)
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    const roles = await client.query(
      `select rolname, array(select s from unnest(rolconfig) s where s like '%timeout=%' order by s)
         as timeouts from pg_roles where rolname = any($1)`,
      [[runLogin, migrateLogin]],
    )
    function timeoutsOf(login: string) {
      return roles.rows.find((row) => row.rolname === login)?.timeouts
    }
    return { run: timeoutsOf(runLogin), migrate: timeoutsOf(migrateLogin) }
  } finally {
    await client.end()
  }
}

/**
 * Takes the app's schema and logins out of the company's database, as a restore to a minute before
 * its first send would: the Hub's repair must bring them back.
 */
export async function forgetApp(
  owner: DatabaseUrl,
  projectId: ProjectId,
  appLoginKey: AppLoginKey,
) {
  const postgres = createCompanyPostgres({ transport: pgTransport, appLoginKey })
  return (await postgres.dropApp(owner, projectId)).kind
}

/**
 * The company's database as an app made before the published data has it: no place for it, the
 * login's path with the app's schema alone and temporary tables everyone's.
 */
export async function forgetPublishedPlace(owner: DatabaseUrl, projectId: ProjectId) {
  const { schema, runLogin, readLogin, migrateLogin } = appLogin(projectId)
  const database = new URL(owner.reveal()).pathname.slice(1)
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    await client.query(`DROP SCHEMA "${dataSchema(projectId)}" CASCADE`)
    for (const login of [runLogin, readLogin])
      await client.query(`ALTER ROLE "${login}" SET search_path = "${schema}"`)
    await client.query(`REVOKE TEMPORARY ON DATABASE ${database} FROM "${migrateLogin}"`)
    await client.query(`GRANT TEMPORARY ON DATABASE ${database} TO PUBLIC`)
  } finally {
    await client.end()
  }
}

/** One statement as one of the company database's logins, with the password derived from the key. */
export async function queryAsLogin(
  owner: DatabaseUrl,
  login: string,
  appLoginKey: AppLoginKey,
  text: string,
) {
  const url = new URL(owner.reveal())
  url.username = login
  url.password = await appLoginPassword({ key: appLoginKey.reveal(), login })
  const client = new pg.Client({ connectionString: url.toString() })
  await client.connect()
  try {
    return (await client.query(text)).rows
  } finally {
    await client.end()
  }
}

/** Takes the read login out of a Projeto's app, as an app made before the login existed has none. */
export async function forgetReadLogin(owner: DatabaseUrl, projectId: ProjectId) {
  const { schema, readLogin } = appLogin(projectId)
  const [s, data, read] = [schema, dataSchema(projectId), readLogin].map(
    (name) => `"${name.replaceAll('"', '""')}"`,
  )
  await asMigrateLogin(owner, projectId, async (client) => {
    await client.query(`REVOKE ALL ON ALL TABLES IN SCHEMA ${s} FROM ${read}`)
    await client.query(`REVOKE USAGE ON SCHEMA ${s} FROM ${read}`)
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA ${s} REVOKE SELECT ON TABLES FROM ${read}`,
    )
  })
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    const publisher = await client.query(
      `select a.rolname from pg_default_acl d join pg_roles a on a.oid = d.defaclrole
        where d.defaclnamespace = to_regnamespace($1)`,
      [data],
    )
    await client.query(`set role "${publisher.rows[0].rolname}"`)
    await client.query(
      `ALTER DEFAULT PRIVILEGES IN SCHEMA ${data} REVOKE SELECT ON TABLES FROM ${read}`,
    )
    await client.query(`REVOKE SELECT ON ALL TABLES IN SCHEMA ${data} FROM ${read}`)
    await client.query('reset role')
    await client.query(`REVOKE USAGE ON SCHEMA ${data} FROM ${read}`)
    await client.query(`DROP ROLE ${read}`)
  } finally {
    await client.end()
  }
}

/** The Hub's acts on a company's database over the test server, with the test's app login key. */
export function testCompanyPostgres(key: AppLoginKey, transport: SqlTransport = pgTransport) {
  return createCompanyPostgres({ transport, appLoginKey: key })
}

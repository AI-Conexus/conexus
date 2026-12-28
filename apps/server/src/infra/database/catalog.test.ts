import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { CompanyId, PersonId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { TestDatabase } from '../../testing/test-database.ts'
import { createTestDatabase, withRoleLock } from '../../testing/test-database.ts'

const run = promisify(execFile)

const APPROVED = readFileSync(
  join(import.meta.dirname, '..', '..', '..', 'database-grants.sql'),
  'utf8',
)
  .split('\n')
  .filter((line) => line !== '' && !line.startsWith('--'))
  .join('\n')

const OBJECT_LINES =
  /^(ALTER .* OWNER TO |GRANT |REVOKE |ALTER DEFAULT PRIVILEGES |ALTER DATABASE .* SET |ALTER ROLE .* IN DATABASE )/
const ROLE_LINES = /^(CREATE ROLE|ALTER ROLE|GRANT|REVOKE) /

// The harness names are replaced by fixed words, so the approved file holds what production has.
const SUPERUSER = 'postgres'
const OWNER_WORD = 'test_owner'
const SUPERUSER_WORD = 'test_superuser'
const DATABASE_WORD = 'hub_database'
const MASTRA_WORD = 'mastra_database'

type Dumped = TestDatabase & { container: string }

/** The snapshot needs pg_dump 18, which runs inside the container that serves the tests. */
function dumped(t: TestContext, test: TestDatabase): Dumped | undefined {
  const { container } = test
  if (container !== undefined) return { ...test, container }
  t.skip('opt-in: pg_dump 18 runs inside CONEXUS_TEST_DATABASE_CONTAINER')
  return undefined
}

// The PostgreSQL 18 client that dumps is the one in the container that serves the tests.
async function dump(test: Dumped, program: string, args: string[]): Promise<string[]> {
  const { container } = test
  const owner = new URL(test.ownerUrl.reveal())
  const { stdout } = await run(
    'docker',
    [
      'exec',
      `--env=PGPASSWORD=${decodeURIComponent(owner.password)}`,
      container,
      program,
      '--host=localhost',
      `--username=${decodeURIComponent(owner.username)}`,
      ...args,
    ],
    {
      timeout: 30_000,
      killSignal: 'SIGKILL',
    },
  )
  return stdout.split('\n')
}

function named(text: string, name: string, word: string): string {
  return text.replace(new RegExp(`\\b${name}\\b`, 'g'), word)
}

async function snapshotOf(test: Dumped): Promise<string> {
  const url = new URL(test.ownerUrl.reveal())
  const database = url.pathname.slice(1)
  const owner = decodeURIComponent(url.username)
  const objects = await dump(test, 'pg_dump', ['--create', '--schema-only', database])
  const mastra = new URL(test.mastraUrl.reveal()).pathname.slice(1)
  // Mastra's tables are born with the template and belong to its login, which the owner cannot read;
  // the snapshot is of the database's own grants, so the `mastra` schema stays out of the dump.
  const mastraObjects = await dump(test, 'pg_dump', [
    '--create',
    '--schema-only',
    '--exclude-schema=mastra',
    '--exclude-schema=mastra_lab',
    mastra,
  ])
  const roles = await dump(test, 'pg_dumpall', ['--roles-only', '--no-role-passwords'])
  function harness(line: string): boolean {
    return new RegExp(`^(CREATE|ALTER) ROLE (${owner}|${SUPERUSER})\\b`).test(line)
  }
  // The test server also holds the logins of the companies' apps, another file's included;
  // production keeps those on Neon, outside the Hub's cluster.
  const appLogin = /\b(app_\w+_(run|migrate|read)|conexus_publish_\w+)\b/
  return [
    ...objects.filter((line) => OBJECT_LINES.test(line)),
    ...mastraObjects
      .filter((line) => OBJECT_LINES.test(line))
      .map((line) => named(line, mastra, MASTRA_WORD)),
    ...roles.filter((line) => ROLE_LINES.test(line) && !harness(line) && !appLogin.test(line)),
  ]
    .map((line) =>
      named(
        named(named(line, database, DATABASE_WORD), owner, OWNER_WORD),
        SUPERUSER,
        SUPERUSER_WORD,
      ),
    )
    .join('\n')
}

test('o instantâneo depois de migrate é o de database-grants.sql', async (t) => {
  const database = dumped(t, await createTestDatabase(t))
  if (database === undefined) return
  assert.equal(await withRoleLock(() => snapshotOf(database)), APPROVED)
})

// Roles belong to the whole server, so a planted role or membership is made and undone inside the
// lock. Giving an object to hub_runtime needs the owner to be its member for a moment.
const MEMBER = 'grant hub_runtime to current_user'
const NOT_MEMBER = 'revoke hub_runtime from current_user'
const PLANTED: [string, string[], string, string[]?][] = [
  [
    'um schema de que hub_runtime é dono',
    [MEMBER, 'create schema planted authorization hub_runtime'],
    'ALTER SCHEMA planted OWNER TO hub_runtime;',
    [NOT_MEMBER],
  ],
  [
    'uma permissão padrão para hub_runtime',
    ['alter default privileges in schema hub grant delete on tables to hub_runtime'],
    `ALTER DEFAULT PRIVILEGES FOR ROLE ${OWNER_WORD} IN SCHEMA hub GRANT DELETE ON TABLES TO hub_runtime;`,
  ],
  [
    'uma concessão a mais',
    ['grant insert on drizzle.__drizzle_migrations to hub_runtime'],
    'GRANT SELECT,INSERT ON TABLE drizzle.__drizzle_migrations TO hub_runtime;',
  ],
  [
    'CREATE no banco',
    ['grant create on database $db to hub_runtime'],
    `GRANT CREATE,CONNECT ON DATABASE ${DATABASE_WORD} TO hub_runtime;`,
  ],
  [
    'um banco de que hub_runtime é dono',
    [MEMBER, 'alter database $db owner to hub_runtime'],
    `ALTER DATABASE ${DATABASE_WORD} OWNER TO hub_runtime;`,
    ['alter database $db owner to current_user', NOT_MEMBER],
  ],
  [
    'uma configuração do papel neste banco',
    ['alter role hub_runtime in database $db set statement_timeout = 0'],
    `ALTER ROLE hub_runtime IN DATABASE ${DATABASE_WORD} SET statement_timeout TO '0';`,
  ],
  [
    'um papel a mais',
    ['create role planted_login login'],
    'CREATE ROLE planted_login;',
    ['drop role planted_login'],
  ],
  [
    'DELETE em auth.session para a empresa',
    ['grant delete on auth.session to hub_company'],
    'GRANT SELECT,DELETE ON TABLE auth.session TO hub_company;',
  ],
]
for (const [name, statements, line, undo = []] of PLANTED) {
  test(`o instantâneo recusa ${name}`, async (t) => {
    const database = dumped(t, await createTestDatabase(t))
    if (database === undefined) return
    const databaseName = new URL(database.ownerUrl.reveal()).pathname.slice(1)
    const actual = await withRoleLock(async () => {
      try {
        for (const statement of statements) {
          await database.asOwner(statement.replaceAll('$db', databaseName))
        }
        return await snapshotOf(database)
      } finally {
        for (const statement of undo) {
          await database.asOwner(statement.replaceAll('$db', databaseName))
        }
      }
    })
    assert.notEqual(actual, APPROVED)
    assert.ok(actual.split('\n').includes(line), actual)
  })
}

// The Hub's company login (hub_company) is the one the grants of the alert recipients are for: hub_runtime
// has no USAGE on those schemas, so its refusal would not say the grant is narrow.
const COMPANY_SCOPE = {
  kind: 'COMPANY',
  companyId: CompanyId.parse('companyAAAAAAAAAAAAAAAAAAAAAAAAA'),
  personId: PersonId.parse('someone'),
} as const

type Door = 'installation' | 'company'
const REFUSED: [string, Door, ReturnType<typeof sql>][] = [
  // Step 4.2: the Hub never deletes a client; step 5 brings that grant.
  ['DELETE de operations.client', 'installation', sql`delete from operations.client`],
  ['DDL em auth', 'installation', sql`alter table auth.session add column planted text`],
  [
    'UPDATE de notifications.alert_recipient',
    'company',
    sql`update notifications.alert_recipient set email = '' where false`,
  ],
]
for (const [name, door, statement] of REFUSED) {
  test(`o login do Hub recebe 42501 em ${name}`, async (t) => {
    const { database } = await createTestDatabase(t)
    await assert.rejects(
      door === 'company'
        ? database.command(COMPANY_SCOPE, (tx) => tx.execute(statement))
        : database.installation((tx) => tx.execute(statement)),
      (error: unknown) => {
        assert.ok(error instanceof Error && error.cause instanceof Error && 'code' in error.cause)
        assert.equal(error.cause.code, '42501')
        return true
      },
    )
  })
}

test('o escopo da pessoa saiu com as políticas da biblioteca: set role hub_person falha, o papel não existe', async (t) => {
  const { database, asOwner } = await createTestDatabase(t)
  await assert.rejects(
    database.installation((tx) => tx.execute(sql`set local role hub_person`)),
    (error: unknown) => {
      assert.ok(error instanceof Error && error.cause instanceof Error && 'code' in error.cause)
      assert.equal(error.cause.code, '22023')
      return true
    },
  )
  assert.deepEqual(await asOwner(`select 1 from pg_roles where rolname = 'hub_person'`), [])
})

test('o login do Hub tem os verbos da lista de e-mails de aviso', async (t) => {
  const { database } = await createTestDatabase(t)
  const statements = [
    sql`select 1 from notifications.alert_recipient where false`,
    sql`insert into notifications.alert_recipient select * from notifications.alert_recipient where false`,
    sql`delete from notifications.alert_recipient where false`,
  ]
  await database.command(COMPANY_SCOPE, async (tx) => {
    for (const statement of statements) await tx.execute(statement)
  })
})

// The tables that hold no company data, or are reached only through a proof, so they have no policy
// (`drizzle.__drizzle_migrations` is migrate's own bookkeeping). The library tables of `auth` are
// the library's: its handler checks membership and permission in every endpoint, and the Hub's login
// reaches them (card auth-do-zero, U2; decision 0039 held there only for the code of the Hub itself).
// A table not listed here and without one fails this test: say why it may go without, or police it.
const WITHOUT_POLICY = [
  'auth.account',
  'auth.company',
  'auth.invitation',
  'auth.member',
  'auth.rate_limit',
  'auth.session',
  'auth.team',
  'auth.team_member',
  'auth.user',
  'auth.verification',
  'drizzle.__drizzle_migrations',
]

test('toda tabela de todo esquema tem política por linha, sem FORCE, salvo as da lista', async (t) => {
  const { asOwner } = await createTestDatabase(t)
  const tables = await asOwner(`select n.nspname || '.' || c.relname as name,
      c.relrowsecurity as enabled, c.relforcerowsecurity as forced
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and n.nspname not in ('information_schema', 'public')
      and n.nspname not like 'pg\\_%' order by 1`)
  // The owner only runs migrate (data D9), so it passes the policies and nobody else does.
  assert.deepEqual(
    tables.filter((row) => row.forced),
    [],
  )
  assert.deepEqual(
    tables.filter((row) => !row.enabled).map((row) => row.name),
    WITHOUT_POLICY,
  )
  for (const name of WITHOUT_POLICY) {
    assert.ok(
      tables.some((row) => row.name === name),
      `${name} is in the list but is no table`,
    )
  }
})

test('o login do Hub não lê nem grava as tabelas de empresa', async (t) => {
  const { database } = await createTestDatabase(t)
  for (const table of ['operations.client']) {
    await assert.rejects(
      database.installation((tx) => tx.execute(sql.raw(`select 1 from ${table}`))),
      (error: unknown) => {
        assert.ok(error instanceof Error && error.cause instanceof Error && 'code' in error.cause)
        assert.equal(error.cause.code, '42501', table)
        return true
      },
    )
  }
})

import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import { createServer } from 'node:http'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { appLogin, appLoginPassword, CompanyId, ProjectId } from '@conexus/contracts'
import { neonConfig } from '@neondatabase/serverless'
import pg from 'pg'
import { testAppsConfig } from '../../../infra/cloudflare/test-cloudflare.ts'
import { unreachableDatabaseUrl } from '../../../testing/test-database.ts'
import { createCompanyPostgres, neonTransport } from '../public.ts'
import {
  appLoginTimeoutsOf,
  appTablesOf,
  countingTransport,
  createCompanyDatabase,
  pgTransport,
  plantApplied,
  previousVersionOf,
  savedOf,
} from './test-company-postgres.ts'
import type { MigrationCase, Outcome } from './test-migration-cases.ts'
import { ALLOWED_PROBES, MIGRATION_CASES, REFUSED_PROBES, SEED } from './test-migration-cases.ts'

const KEY = testAppsConfig().appLoginKey
const MIGRATION = {
  id: '001_recado',
  statements: [
    'CREATE TABLE recado (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, texto text NOT NULL)',
  ],
}
type Owner = Awaited<ReturnType<typeof createCompanyDatabase>>
const postgres = createCompanyPostgres({ transport: pgTransport, appLoginKey: KEY })

const COMPANY = CompanyId.parse('companyAAAAAAAAAAAAAAAAAAAAAAAAA')

function appOf(id: ProjectId) {
  return { companyId: COMPANY, projectId: id }
}

function projectId(): ProjectId {
  return ProjectId.parse(randomBytes(16).toString('hex').replace(/^./, 'P'))
}

/** Runs one statement as one of the app's logins, with the password derived from the key. */
async function asLogin(owner: Owner, login: string, text: string) {
  const url = new URL(owner.reveal())
  url.username = login
  url.password = await appLoginPassword({ key: KEY.reveal(), login })
  const client = new pg.Client({ connectionString: url.toString() })
  await client.connect()
  try {
    return (await client.query(text)).rows
  } catch (error) {
    return { refused: error instanceof pg.DatabaseError ? error.code : 'unknown' }
  } finally {
    await client.end()
  }
}

test('banco do app: logins por SQL, nenhum superusuário; repetido após corte acha tudo e não migra duas vezes', async (t) => {
  const owner = await createCompanyDatabase(t)
  const id = projectId()
  const logins = appLogin(id)
  function sent(list: Parameters<typeof postgres.migrate>[2]) {
    return postgres.migrate(owner, logins, list, [])
  }
  const { runLogin, migrateLogin } = logins
  // A cut after the first login: the next run finds it and makes the rest.
  const cut = await appLoginPassword({ key: KEY.reveal(), login: migrateLogin })
  await pgTransport(
    owner,
    [{ text: `CREATE ROLE "${migrateLogin}" LOGIN PASSWORD '${cut}'` }],
    AbortSignal.timeout(5_000),
  )
  assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
  assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
  const roles = await asLogin(
    owner,
    runLogin,
    `select rolname, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls from pg_roles
      where rolname in ('${runLogin}', '${migrateLogin}') order by rolname`,
  )
  assert.deepEqual(roles, [
    {
      rolname: migrateLogin,
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolbypassrls: false,
    },
    {
      rolname: runLogin,
      rolsuper: false,
      rolcreaterole: false,
      rolcreatedb: false,
      rolbypassrls: false,
    },
  ])
  assert.deepEqual(await appLoginTimeoutsOf(owner, id), {
    run: ['statement_timeout=5000', 'transaction_timeout=6000'],
    migrate: [],
  })
  assert.deepEqual(await sent([MIGRATION]), { kind: 'DONE', applied: 1 })
  assert.deepEqual(await sent([MIGRATION]), { kind: 'DONE', applied: 0 })
  assert.deepEqual(
    await asLogin(owner, runLogin, "insert into recado (texto) values ('oi') returning id"),
    [{ id: '1' }],
  )
  assert.deepEqual(await asLogin(owner, runLogin, 'select id from conexus_migration'), {
    refused: '42501',
  })
  const changed = [{ ...MIGRATION, statements: ['CREATE TABLE recado (texto text)'] }]
  assert.deepEqual(await sent(changed), { kind: 'CHANGED', id: MIGRATION.id })
  const broken = [
    MIGRATION,
    { id: '002_extra', statements: ['CREATE TABLE extra (v text)'] },
    { id: '003_quebrada', statements: ['INSERT INTO nada VALUES (1)'] },
  ]
  assert.partialDeepStrictEqual(await sent(broken), { kind: 'REFUSED', code: '42P01' })
  assert.deepEqual(await appTablesOf(owner, id), {
    tables: ['conexus_migration', 'recado'],
    ledger: [MIGRATION.id],
  })
  // Voltar to a version without a later migration: the repair finds nothing to do, not a change.
  const later = [MIGRATION, { id: '002_extra', statements: ['CREATE TABLE extra (v text)'] }]
  assert.deepEqual(await sent(later), { kind: 'DONE', applied: 1 })
  assert.deepEqual(await sent([MIGRATION]), { kind: 'DONE', applied: 0 })
})

test('banco do app: o login de execução corta uma instrução de 6 s com 57014; o de migração não tem prazo', async (t) => {
  const owner = await createCompanyDatabase(t)
  const id = projectId()
  assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
  const { runLogin, migrateLogin } = appLogin(id)
  assert.deepEqual(await asLogin(owner, runLogin, 'select pg_sleep(6)'), { refused: '57014' })
  assert.deepEqual(await asLogin(owner, migrateLogin, 'show statement_timeout'), [
    { statement_timeout: '0' },
  ])
})

test('banco do app: os logins de um app não leem nem gravam no esquema de outro', async (t) => {
  const owner = await createCompanyDatabase(t)
  const [one, two] = [projectId(), projectId()]
  for (const id of [one, two]) {
    assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
    const done = await postgres.migrate(owner, appLogin(id), [MIGRATION], [])
    assert.deepEqual(done, { kind: 'DONE', applied: 1 })
  }
  const other = `"${appLogin(two).schema}".recado`
  for (const login of [appLogin(one).runLogin, appLogin(one).migrateLogin]) {
    for (const text of [
      `select * from ${other}`,
      `insert into ${other} (texto) values ('ataque')`,
      `create table "${appLogin(two).schema}".plantada (v text)`,
      `set role "${appLogin(two).runLogin}"`,
    ]) {
      assert.deepEqual(await asLogin(owner, login, text), { refused: '42501' }, `${login}: ${text}`)
    }
  }
  assert.deepEqual((await postgres.dropApp(owner, one)).kind, 'DONE')
  assert.deepEqual((await postgres.dropApp(owner, one)).kind, 'DONE')
  assert.deepEqual(await appTablesOf(owner, one), { tables: [], ledger: [] })
  assert.deepEqual((await appTablesOf(owner, two)).tables, ['conexus_migration', 'recado'])
})

/** A Projeto's app with the seed's tables and rows saved by its first version. */
async function seeded(owner: Owner): Promise<ProjectId> {
  const id = projectId()
  assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
  const done = await postgres.migrate(owner, appLogin(id), [SEED], [])
  assert.deepEqual(done, { kind: 'DONE', applied: 1 })
  return id
}

/** Each case's answer, whether the schema kept every table and row, and the previous version. */
async function outcomesOf(t: TestContext, outcome: Outcome) {
  const owner = await createCompanyDatabase(t)
  const cases = MIGRATION_CASES.filter((one) => one.outcome === outcome)
  const got: Record<string, unknown> = {}
  for (const one of cases) {
    const id = await seeded(owner)
    const before = await savedOf(owner, id)
    const migrations = [SEED, { id: '002_caso', statements: one.statements }]
    const migrated = await postgres.migrate(owner, appLogin(id), migrations, [])
    // The names a refusal carries are proved through the send, in send-migrations.test.ts.
    const answer =
      migrated.kind === 'REFUSED' ? { kind: migrated.kind, code: migrated.code } : migrated
    const kept = isDeepStrictEqual(before, await savedOf(owner, id))
    got[one.name] =
      outcome === 'PASS'
        ? { answer, previous: await previousVersionOf(owner, id, KEY) }
        : { answer, kept }
  }
  return { cases, got }
}

function expected(cases: readonly MigrationCase[], each: unknown) {
  return Object.fromEntries(cases.map((one) => [one.name, each]))
}

for (const [name, outcome] of [
  ['garantia: o que quebraria o Voltar é CX001 e nada muda', 'CX001'],
  ['garantia: valor salvo que some ou muda é CX002', 'CX002'],
] as const) {
  test(name, async (t) => {
    const { cases, got } = await outcomesOf(t, outcome)
    assert.deepEqual(
      got,
      expected(cases, { answer: { kind: 'REFUSED', code: outcome }, kept: true }),
    )
  })
}

test('garantia: as reescritas, O4, Sa4, soltar a regra e as colunas json passam, e a versão anterior lê e grava', async (t) => {
  const { cases, got } = await outcomesOf(t, 'PASS')
  const passed = { answer: { kind: 'DONE', applied: 1 }, previous: 'reads and writes' }
  assert.deepEqual(got, expected(cases, passed))
})

test('o banco recusa sozinho e nada muda', async (t) => {
  const got: Record<string, unknown> = {}
  const want: Record<string, unknown> = {}
  for (const outcome of ['23502', '23505', '22P02', '22008', '2BP01'] as const) {
    const each = await outcomesOf(t, outcome)
    Object.assign(got, each.got)
    Object.assign(
      want,
      expected(each.cases, { answer: { kind: 'REFUSED', code: outcome }, kept: true }),
    )
  }
  assert.deepEqual(got, want)
})

test('lista fixa: só passa o que a garantia vê', async (t) => {
  const owner = await createCompanyDatabase(t)
  const id = await seeded(owner)
  const logins = appLogin(id)
  let calls = 0
  const counting = countingTransport(() => {
    calls++
  })
  const counted = createCompanyPostgres({ transport: counting, appLoginKey: KEY })
  const got: Record<string, unknown> = {}
  const want: Record<string, unknown> = {}
  for (const { name, statement, subject } of REFUSED_PROBES) {
    calls = 0
    const probe = { id: '002_sonda', statements: ['SELECT 1', statement] }
    got[name] = { answer: await counted.migrate(owner, logins, [SEED, probe], []), calls }
    const rule = { migration: '002_sonda', statement: 2, subject }
    want[name] = { answer: { kind: 'REFUSED_BY_RULE', rule }, calls: 1 }
  }
  assert.deepEqual(got, want)
  const reached: Record<string, boolean> = {}
  for (const { name, statement } of ALLOWED_PROBES) {
    calls = 0
    const probe = { id: `003_${name.toLowerCase()}`, statements: [statement] }
    const answer = await counted.migrate(owner, logins, [SEED, probe], [])
    reached[name] = answer.kind !== 'REFUSED_BY_RULE' && calls === 2
  }
  assert.deepEqual(reached, Object.fromEntries(ALLOWED_PROBES.map(({ name }) => [name, true])))
  // A view applied before step 15 is not read again: the next version's migration runs.
  const view = {
    id: '002_vista',
    statements: ['CREATE VIEW vista AS SELECT cliente FROM encomenda'],
  }
  await plantApplied(owner, id, view)
  const next = {
    id: '003_whatsapp',
    statements: ['ALTER TABLE encomenda ADD COLUMN whatsapp text'],
  }
  assert.deepEqual(await counted.migrate(owner, logins, [SEED, view, next], []), {
    kind: 'DONE',
    applied: 1,
  })
})

// Neon's HTTP proxy at its door (T14): the program's transport reads a reply only up to its cap.

async function proxyAt(t: TestContext, answer: (response: ServerResponse) => void) {
  const server = createServer((request, response) => {
    request.resume()
    request.on('end', () => answer(response))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert.ok(address !== null && typeof address === 'object')
  neonConfig.fetchEndpoint = `http://127.0.0.1:${address.port}/sql`
}

const ONE_ROW = {
  results: [
    {
      command: 'SELECT',
      rowCount: 1,
      fields: [{ name: 'n', dataTypeID: 25 }],
      rows: [['um']],
      rowAsArray: true,
    },
  ],
}

test('transporte do Neon: a resposta sem tamanho declarado que passa de 1 MiB é silêncio; a pequena chega', async (t) => {
  let big = false
  await proxyAt(t, (response) => {
    response.writeHead(200, { 'content-type': 'application/json' })
    if (!big) return response.end(JSON.stringify(ONE_ROW))
    const row = JSON.stringify({ ...ONE_ROW.results[0], rows: [['x'.repeat(64 * 1024)]] })
    response.write('{"results":[')
    for (let i = 0; i < 40; i++) response.write(`${i === 0 ? '' : ','}${row}`)
    response.end(']}')
  })
  const owner = await unreachableDatabaseUrl()
  const statements = [{ text: 'SELECT 1' }]
  const signal = AbortSignal.timeout(10_000)
  assert.deepEqual(await neonTransport(owner, statements, signal), {
    kind: 'DONE',
    value: [[{ n: 'um' }]],
  })
  big = true
  assert.deepEqual(await neonTransport(owner, statements, signal), { kind: 'NO_ANSWER' })
})

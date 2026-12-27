import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'
import {
  appCheckLogin,
  appLogin,
  appLoginPassword,
  CompanyId,
  dataSchema,
  ProjectId,
  publishLogin,
} from '@conexus/contracts'
import pg from 'pg'
import { testAppsConfig } from '../../../infra/cloudflare/test-cloudflare.ts'
import { createCompanyDatabase, testCompanyPostgres } from './test-company-postgres.ts'

const KEY = testAppsConfig().appLoginKey
const MIGRATION = {
  id: '001_recado',
  statements: ['CREATE TABLE recado (id int PRIMARY KEY, texto text NOT NULL)'],
}
type Owner = Awaited<ReturnType<typeof createCompanyDatabase>>
const postgres = testCompanyPostgres(KEY)

function projectId(): ProjectId {
  return ProjectId.parse(randomBytes(16).toString('hex').replace(/^./, 'P'))
}

function companyId(): CompanyId {
  return CompanyId.parse(randomBytes(16).toString('hex').replace(/^./, 'C'))
}
const COMPANY = companyId()

function appOf(id: ProjectId) {
  return { companyId: COMPANY, projectId: id }
}

async function rowsOf(owner: Owner, text: string, values: unknown[]) {
  const client = new pg.Client({ connectionString: owner.reveal() })
  await client.connect()
  try {
    return (await client.query(text, values)).rows
  } finally {
    await client.end()
  }
}

/** One statement as one of the app's logins: its rows, or the SQLSTATE that refused it. */
async function asLogin(owner: Owner, login: string, text: string) {
  const url = new URL(owner.reveal())
  url.username = login
  url.password = await appLoginPassword({ key: KEY.reveal(), login })
  // The read login's read-only default is depth; each refusal here is the grants' own.
  url.searchParams.set('options', '-c default_transaction_read_only=off')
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

/** A published table as the lake task's publisher makes one: its own login, on the company's schema. */
async function published(owner: Owner, id: ProjectId, table: string) {
  const name = `"${dataSchema(id)}".${table}`
  const made = await asLogin(
    owner,
    publishLogin(COMPANY),
    `create table ${name} (numero int primary key);`,
  )
  assert.deepEqual(made, [], JSON.stringify(made))
  assert.deepEqual(
    await asLogin(owner, publishLogin(COMPANY), `insert into ${name} values (1) returning numero`),
    [{ numero: 1 }],
  )
}

const REFUSED = { refused: '42501' }

test('banco do app: o app lê os dados publicados e não escreve', async (t) => {
  const owner = await createCompanyDatabase(t)
  const [one, two] = [projectId(), projectId()]
  for (const id of [one, two]) {
    assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
    await published(owner, id, 'pedidos')
  }
  const { runLogin, readLogin, migrateLogin } = appLogin(one)
  for (const login of [runLogin, readLogin])
    assert.deepEqual(
      await asLogin(owner, login, 'select numero from pedidos'),
      [{ numero: 1 }],
      login,
    )
  const other = `"${dataSchema(two)}".pedidos`
  for (const login of [runLogin, readLogin]) {
    for (const text of [
      'insert into pedidos values (2)',
      'update pedidos set numero = 2',
      'delete from pedidos',
      'drop table pedidos',
      `create table "${dataSchema(one)}".plantada (v int)`,
      'create temp table escondida (v int)',
      `select * from ${other}`,
      `set role "${publishLogin(COMPANY)}"`,
    ])
      assert.deepEqual(await asLogin(owner, login, text), REFUSED, `${login}: ${text}`)
  }
  assert.deepEqual(
    await asLogin(owner, migrateLogin, `select * from "${dataSchema(one)}".pedidos`),
    REFUSED,
  )
})

test('banco do app: cada comando do publicador tem prazo, posto pelo Hub', async (t) => {
  const owner = await createCompanyDatabase(t)
  assert.equal((await postgres.ensureApp(owner, appOf(projectId()))).kind, 'DONE')
  assert.deepEqual(await asLogin(owner, publishLogin(COMPANY), 'show statement_timeout'), [
    { statement_timeout: '2min' },
  ])
})

test('banco do app: as migrações conferem o resultado com TEMPORARY revogado do PUBLIC', async (t) => {
  const owner = await createCompanyDatabase(t)
  const id = projectId()
  const extra = { id: '002_extra', statements: ['ALTER TABLE recado ADD COLUMN quando date'] }
  assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
  assert.deepEqual(await postgres.migrate(owner, appLogin(id), [MIGRATION], []), {
    kind: 'DONE',
    applied: 1,
  })
  assert.deepEqual(await postgres.migrate(owner, appLogin(id), [MIGRATION, extra], []), {
    kind: 'DONE',
    applied: 1,
  })
  assert.equal((await postgres.resetCheck(owner, appOf(id))).kind, 'DONE')
  assert.deepEqual(await postgres.migrate(owner, appCheckLogin(id), [MIGRATION, extra], []), {
    kind: 'DONE',
    applied: 2,
  })
})

test('banco do app: a conferência lê os dados publicados', async (t) => {
  const owner = await createCompanyDatabase(t)
  const id = projectId()
  const { runLogin } = appCheckLogin(id)
  assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
  await published(owner, id, 'pedidos')
  // Twice: the second conference finds its logins and grants already there.
  for (let at = 0; at < 2; at += 1)
    assert.equal((await postgres.resetCheck(owner, appOf(id))).kind, 'DONE')
  await published(owner, id, 'itens')
  assert.deepEqual(await asLogin(owner, runLogin, 'show search_path'), [
    { search_path: `"${appCheckLogin(id).schema}", "${dataSchema(id)}"` },
  ])
  for (const table of ['pedidos', 'itens'])
    assert.deepEqual(await asLogin(owner, runLogin, `select numero from ${table}`), [{ numero: 1 }])
  assert.deepEqual(await asLogin(owner, runLogin, 'delete from pedidos'), REFUSED)
})

test('banco do app: a retirada leva os dados publicados e o publicador da empresa fica', async (t) => {
  const owner = await createCompanyDatabase(t)
  const [one, two] = [projectId(), projectId()]
  for (const id of [one, two]) {
    assert.equal((await postgres.ensureApp(owner, appOf(id))).kind, 'DONE')
    await published(owner, id, 'pedidos')
  }
  assert.equal((await postgres.resetCheck(owner, appOf(one))).kind, 'DONE')
  assert.deepEqual((await postgres.dropApp(owner, one)).kind, 'DONE')
  assert.deepEqual((await postgres.dropApp(owner, one)).kind, 'DONE')
  const names = [one, two].map((id) => dataSchema(id))
  assert.deepEqual(
    await rowsOf(owner, 'select nspname from pg_namespace where nspname = any($1)', [names]),
    [{ nspname: dataSchema(two) }],
  )
  const logins = [appLogin(one), appCheckLogin(one)].flatMap((l) => [l.runLogin, l.migrateLogin])
  assert.deepEqual(
    await rowsOf(owner, 'select rolname from pg_roles where rolname = any($1) order by 1', [
      [...logins, appLogin(one).readLogin, publishLogin(COMPANY)],
    ]),
    [{ rolname: publishLogin(COMPANY) }],
  )
})

test('banco do app: o publicador de uma empresa não abre a outra', async (t) => {
  const owner = await createCompanyDatabase(t)
  const [mine, theirs] = [companyId(), companyId()]
  assert.notEqual(publishLogin(mine), publishLogin(theirs))
  const key = KEY.reveal()
  const passwords = await Promise.all(
    [mine, theirs].map((id) => appLoginPassword({ key, login: publishLogin(id) })),
  )
  assert.notEqual(passwords[0], passwords[1])
  assert.equal(
    (await postgres.ensureApp(owner, { companyId: mine, projectId: projectId() })).kind,
    'DONE',
  )
  // The other company's publisher password does not open this company's.
  const url = new URL(owner.reveal())
  url.username = publishLogin(mine)
  url.password = String(passwords[1])
  const client = new pg.Client({ connectionString: url.toString() })
  await assert.rejects(client.connect(), { code: '28P01' })
})

test('banco do app: dois apps da mesma empresa criados juntos ficam os dois prontos', async (t) => {
  const owner = await createCompanyDatabase(t)
  for (let round = 0; round < 10; round += 1) {
    const company = companyId()
    // Odd rounds start with the company's publisher already there, the usual case.
    if (round % 2 === 1)
      await postgres.ensureApp(owner, { companyId: company, projectId: projectId() })
    const made = await Promise.all(
      [projectId(), projectId(), projectId()].map((id) =>
        postgres.ensureApp(owner, { companyId: company, projectId: id }),
      ),
    )
    assert.deepEqual(
      made.map(({ kind }) => kind),
      ['DONE', 'DONE', 'DONE'],
      JSON.stringify(made),
    )
  }
})

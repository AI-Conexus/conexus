import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Dataset } from '@conexus/app-contract'
import { appLogin, dataSchema, ProjectId, publishLogin } from '@conexus/hub-api'
import { queryAsLogin } from '../../platform/test-app-logins.ts'
import { appTablesOf } from '../../platform/test-company-postgres.ts'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import { CARLA, call } from '../identity/test-hub.ts'
import { memberOn } from '../identity/test-library.ts'
import { confer } from './test-conference.ts'
import { companyForVersions, folder, plantLakeTable, send } from './test-versions.ts'

const NOTAS: Dataset = { alias: 'notas', table: 'sankhya_tgfcab', columns: ['nunota'] }
const ITENS: Dataset = { alias: 'itens', table: 'sankhya_tgfite', columns: ['codprod'] }

/** A company whose lake has the invoices and their items, and a Projeto with no version yet. */
async function lakeReady(t: Parameters<typeof companyForVersions>[0]) {
  const subject = await companyForVersions(t)
  await plantLakeTable(subject, 'sankhya_tgfcab', ['nunota', 'vlrnota'])
  await plantLakeTable(subject, 'sankhya_tgfite', ['codprod'])
  return subject
}

type Subject = Awaited<ReturnType<typeof lakeReady>>

/** The tables of the app's published data, made as the lake's task makes them: by the publisher. */
async function published(subject: Subject, ...made: string[]) {
  const id = ProjectId.parse(subject.projectId)
  const { owner, companyId, hub } = subject
  const schema = `"${dataSchema(id)}"`
  function asPublisher(text: string) {
    return queryAsLogin(owner, publishLogin(companyId), hub.config.appLoginKey, text)
  }
  for (const table of made) await asPublisher(`create table ${schema}.${table} (v int)`)
  const rows = await asPublisher(
    `select tablename from pg_tables where schemaname = '${dataSchema(id)}' order by 1`,
  )
  return rows.map((row) => row.tablename)
}

async function publish(subject: Subject, number: number) {
  const route = `${subject.projects}/${subject.projectId}/published-version`
  const response = await call(subject.hub, subject.ana, 'PUT', route, { number })
  assert.equal(response.statusCode, 200, response.body)
}

test('a versão que lê uma tabela ou coluna que o lago não tem', async (t) => {
  const subject = await lakeReady(t)
  const table = await send(
    subject,
    subject.ana,
    folder({ data: [{ ...NOTAS, table: 'sankhya_tgfpar' }] }),
  )
  assert.deepEqual(table.preview, {
    state: 'failed',
    number: 1,
    code: 'APP_DATA_NOT_FOUND',
    cause: { kind: 'data', table: 'sankhya_tgfpar' },
  })
  const column = await send(
    subject,
    subject.ana,
    folder({ data: [{ ...NOTAS, columns: ['nunota', 'codparc'] }] }),
  )
  assert.deepEqual(column.preview, {
    state: 'failed',
    number: 2,
    code: 'APP_DATA_NOT_FOUND',
    cause: { kind: 'data', table: 'sankhya_tgfcab', column: 'codparc' },
  })
  const window = await send(
    subject,
    subject.ana,
    folder({ data: [{ ...NOTAS, window: { column: 'dtneg', months: 3 } }] }),
  )
  assert.deepEqual(window.preview, {
    state: 'failed',
    number: 3,
    code: 'APP_DATA_NOT_FOUND',
    cause: { kind: 'data', table: 'sankhya_tgfcab', column: 'dtneg' },
  })
  assert.deepEqual(
    await appTablesOf(subject.owner, ProjectId.parse(subject.projectId)),
    { tables: [], ledger: [] },
    'the refusal comes before the app has a database',
  )
  const good = await send(subject, subject.ana, folder({ data: [NOTAS] }))
  assert.deepEqual(good.preview, { state: 'ready', number: 4 })
})

test('quem não lê a tabela não a declara', async (t) => {
  const subject = await lakeReady(t)
  const developer = await memberOn(subject.hub, subject.companyId, CARLA, 'developer')
  const refused = await send(subject, developer, folder({ data: [NOTAS] }))
  assert.deepEqual(refused.preview, {
    state: 'failed',
    number: 1,
    code: 'NOT_IN_ROLE',
    cause: { kind: 'data', table: 'sankhya_tgfcab' },
  })
  const without = await send(subject, developer)
  assert.deepEqual(without.preview, { state: 'ready', number: 2 })
})

test('quem tem a consulta da ligação não lê a tabela do lago; a tabela concedida basta', async (t) => {
  const subject = await companyForVersions(t)
  const { tableId, connectionId } = await plantLakeTable(subject, 'sankhya_tgfcab', ['nunota'])
  const developer = await memberOn(subject.hub, subject.companyId, CARLA, 'developer')
  const grants = grantsOf(subject.hub, subject.companyId)
  const toCarla = { kind: 'PERSON', personId: developer.id }
  await grants.set(subject.ana, toCarla, connectionId, { kind: 'READ' })
  const refused = await send(subject, developer, folder({ data: [NOTAS] }))
  assert.deepEqual(refused.preview, {
    state: 'failed',
    number: 1,
    code: 'NOT_IN_ROLE',
    cause: { kind: 'data', table: 'sankhya_tgfcab' },
  })
  await grants.set(subject.ana, toCarla, connectionId, { kind: 'NONE' })
  const granted = await grants.lake(subject.ana, toCarla, {
    ...NO_LAKE,
    current: { kind: 'TABLES', tables: [tableId] },
  })
  assert.equal(granted.statusCode, 204, granted.body)
  const ready = await send(subject, developer, folder({ data: [NOTAS] }))
  assert.deepEqual(ready.preview, { state: 'ready', number: 2 })
})

test('com só uma das duas tabelas do lago concedida, a outra recusa a versão', async (t) => {
  const subject = await companyForVersions(t)
  const { tableId } = await plantLakeTable(subject, 'sankhya_tgfcab', ['nunota'])
  await plantLakeTable(subject, 'sankhya_tgfite', ['codprod'])
  const developer = await memberOn(subject.hub, subject.companyId, CARLA, 'developer')
  const granted = await grantsOf(subject.hub, subject.companyId).lake(
    subject.ana,
    { kind: 'PERSON', personId: developer.id },
    { ...NO_LAKE, current: { kind: 'TABLES', tables: [tableId] } },
  )
  assert.equal(granted.statusCode, 204, granted.body)
  const refused = await send(subject, developer, folder({ data: [NOTAS, ITENS] }))
  assert.deepEqual(refused.preview, {
    state: 'failed',
    number: 1,
    code: 'NOT_IN_ROLE',
    cause: { kind: 'data', table: 'sankhya_tgfite' },
  })
})

test('o apelido não toma o nome de uma tabela do app', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana)
  await published(subject, 'sobra')
  const taken = await send(subject, subject.ana, folder({ data: [{ ...NOTAS, alias: 'recado' }] }))
  assert.deepEqual(taken.preview, {
    state: 'failed',
    number: 2,
    code: 'APP_DATA_NAME_TAKEN',
    cause: { kind: 'data', table: 'recado' },
  })
  assert.deepEqual(await published(subject), ['sobra'], 'the refusal drops nothing')
})

test('o dado que nenhuma versão declara sai', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana, folder({ data: [NOTAS] }))
  await publish(subject, 1)
  await published(subject, 'notas', 'itens', 'antiga')
  const second = await send(subject, subject.ana, folder({ data: [ITENS] }))
  assert.deepEqual(second.preview, { state: 'ready', number: 2 })
  assert.deepEqual(await published(subject), ['itens', 'notas'], 'one of the two versions reads')
  await publish(subject, 2)
  assert.deepEqual(await published(subject), ['itens', 'notas'], 'a publish drops nothing')
  await send(subject, subject.ana, folder({ data: [ITENS] }, '#6b2fa3'))
  assert.deepEqual(await published(subject), ['itens'])
})

test('o apelido não troca de tabela', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana, folder({ data: [NOTAS] }))
  await publish(subject, 1)
  const moved = await send(subject, subject.ana, folder({ data: [{ ...ITENS, alias: 'notas' }] }))
  assert.deepEqual(moved.preview, {
    state: 'failed',
    number: 2,
    code: 'APP_DATA_CHANGED',
    cause: { kind: 'data', table: 'notas' },
  })
})

test('a publicação no meio de um envio é lida de novo antes da limpeza', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana, folder({ data: [NOTAS] }))
  await published(subject, 'notas', 'itens')
  const held = subject.hub.postgres.holdMigrate()
  const second = send(subject, subject.ana, folder({ data: [ITENS] }, '#6b2fa3'))
  await held.arrived
  await publish(subject, 1)
  held.release()
  assert.deepEqual((await second).preview, { state: 'ready', number: 2 })
  assert.deepEqual(await published(subject), ['itens', 'notas'])
  const third = subject.hub.postgres.holdMigrate()
  const moved = send(subject, subject.ana, folder({ data: [{ ...NOTAS, alias: 'novo' }] }))
  await third.arrived
  // The published pointer's version reads `novo` from another table by the time the send settles.
  await subject.hub.test.asOwner(
    "update apps.app_version set manifest = jsonb_set(manifest, '{data}', $1::jsonb) where number = 1",
    [JSON.stringify([{ ...ITENS, alias: 'novo' }])],
  )
  third.release()
  assert.deepEqual((await moved).preview, {
    state: 'failed',
    number: 3,
    code: 'APP_DATA_CHANGED',
    cause: { kind: 'data', table: 'novo' },
  })
})

test('a publicação entre a limpeza e o fim do envio não deixa um apelido em duas tabelas', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana, folder({ data: [NOTAS] }))
  const ports = subject.hub.postgres.companyPostgres
  const settle = ports.settleData
  t.mock.method(ports, 'settleData', async (...args: Parameters<typeof settle>) => {
    const settled = await settle(...args)
    await publish(subject, 1)
    return settled
  })
  const moved = await send(subject, subject.ana, folder({ data: [{ ...ITENS, alias: 'notas' }] }))
  assert.deepEqual(moved.preview, {
    state: 'failed',
    number: 2,
    code: 'APP_DATA_CHANGED',
    cause: { kind: 'data', table: 'notas' },
  })
})

test('a conferência recusa o dado com o nome de uma tabela que a migração cria', async (t) => {
  const subject = await lakeReady(t)
  const version = folder({ data: [{ ...NOTAS, alias: 'recado' }] })
  assert.deepEqual(await confer(subject, subject.ana, version), {
    ok: true,
    value: {
      kind: 'MIGRATION_REFUSED',
      failure: 'APP_DATA_NAME_TAKEN',
      cause: { kind: 'data', table: 'recado' },
    },
  })
})

test('o envio que perdeu a vez durante a migração não apaga dado nenhum', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana, folder({ data: [NOTAS] }))
  await published(subject, 'notas')
  const held = subject.hub.postgres.holdMigrate()
  const overtaken = send(subject, subject.ana, folder({}, '#6b2fa3'))
  await held.arrived
  await subject.hub.test.asOwner(
    'update apps.app set sending_version_id = null, claimed_until = null',
  )
  held.release()
  assert.equal((await overtaken).preview?.state, 'failed')
  assert.deepEqual(await published(subject), ['notas'])
})

const DORA = { name: 'Dora Reis', email: 'dora@example.test' }

test('quem não lê a tabela que a publicada lê não envia, nem a versão que a tira', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana, folder({ data: [NOTAS] }))
  await publish(subject, 1)
  const dora = await memberOn(subject.hub, subject.companyId, DORA, 'developer')
  const refused = await send(subject, dora, folder({}, '#6b2fa3'))
  assert.deepEqual(refused.preview, { state: 'failed', number: 2, code: 'APP_DATA_NOT_REACHED' })
})

test('a tabela no banco do app que nenhuma versão declara fecha o envio a quem não lê tudo, e o envio de quem lê a apaga', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana)
  await published(subject, 'notas')
  const dora = await memberOn(subject.hub, subject.companyId, DORA, 'developer')
  const refused = await send(subject, dora, folder({}, '#6b2fa3'))
  assert.deepEqual(refused.preview, { state: 'failed', number: 2, code: 'APP_DATA_NOT_REACHED' })
  assert.deepEqual(await published(subject), ['notas'], 'the refusal drops nothing')
  const admins = await send(subject, subject.ana, folder({}, '#6b2fa3'))
  assert.deepEqual(admins.preview, { state: 'ready', number: 3 })
  assert.deepEqual(await published(subject), [])
})

test('quem lê a tabela envia a versão que volta a declará-la', async (t) => {
  const subject = await companyForVersions(t)
  const { tableId } = await plantLakeTable(subject, 'sankhya_tgfcab', ['nunota'])
  await send(subject, subject.ana)
  await published(subject, 'notas')
  const dora = await memberOn(subject.hub, subject.companyId, DORA, 'developer')
  const granted = await grantsOf(subject.hub, subject.companyId).lake(
    subject.ana,
    { kind: 'PERSON', personId: dora.id },
    { ...NO_LAKE, current: { kind: 'TABLES', tables: [tableId] } },
  )
  assert.equal(granted.statusCode, 204, granted.body)
  const hers = await send(subject, dora, folder({ data: [NOTAS] }))
  assert.deepEqual(hers.preview, { state: 'ready', number: 2 })
})

test('sem resposta do banco do app, o envio de quem não lê tudo falha como banco fora', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana)
  const dora = await memberOn(subject.hub, subject.companyId, DORA, 'developer')
  t.mock.method(subject.hub.postgres.companyPostgres, 'readApp', () =>
    Promise.resolve({ kind: 'FAILED', code: 'APP_DATA_UNAVAILABLE' }),
  )
  const hers = await send(subject, dora, folder({}, '#6b2fa3'))
  assert.deepEqual(hers.preview, { state: 'failed', number: 2, code: 'APP_DATABASE_UNAVAILABLE' })
  const admins = await send(subject, subject.ana, folder({}, '#6b2fa3'))
  assert.deepEqual(admins.preview, { state: 'ready', number: 3 })
})

test('o apelido que a Prévia lia de outra tabela sai no envio, antes da rodada', async (t) => {
  const subject = await lakeReady(t)
  await send(subject, subject.ana, folder({ data: [NOTAS] }))
  await published(subject, 'notas')
  const moved = await send(subject, subject.ana, folder({ data: [{ ...ITENS, alias: 'notas' }] }))
  assert.deepEqual(moved.preview, { state: 'ready', number: 2 })
  const { runLogin } = appLogin(ProjectId.parse(subject.projectId))
  await assert.rejects(
    queryAsLogin(subject.owner, runLogin, subject.hub.config.appLoginKey, 'select * from notas'),
    { code: '42P01' },
  )
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  APP_SESSION_HEADER,
  appLogin,
  dataSchema,
  LakeTableId,
  ProjectId,
  publishLogin,
} from '@conexus/contracts'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import { changeRoleOf, memberOn } from '../../platform/identity/test-library.ts'
import type { Person } from '../../testing/test-hub.ts'
import { call } from '../../testing/test-hub.ts'
import { queryAsLogin } from './postgres/test-app-logins.ts'
import { builderDataOn } from './test-builder-data.ts'
import { opened } from './test-conference.ts'
import { browser, frameHandoff, PEDIDOS, PEDIDOS_PREVIA, redeem } from './test-handoff.ts'
import { companyForVersions, folder, plantLakeTable, send } from './test-versions.ts'

const NOTAS = { alias: 'notas', table: 'sankhya__tgfcab', columns: ['nunota'] }
const DAVI = { name: 'Davi Costa', email: 'davi@example.test' }
const DORA = { name: 'Dora Lima', email: 'dora@example.test' }
const RUI = { name: 'Rui Prado', email: 'rui@example.test' }
const CAIO = { name: 'Caio Mota', email: 'caio@example.test' }

/**
 * Pedidos, whose Prévia reads `notas` from the lake; Davi a developer with no grant, given Pedidos,
 * so the grants decide his Prévia (part 2 of access).
 */
async function world(t: Parameters<typeof companyForVersions>[0]) {
  const subject = await companyForVersions(t)
  const { tableId } = await plantLakeTable(subject, 'sankhya__tgfcab', ['nunota'])
  const davi = await memberOn(subject.hub, subject.companyId, DAVI, 'developer')
  const shared = await call(
    subject.hub,
    subject.ana,
    'PUT',
    `${subject.projects}/${subject.projectId}/people/${davi.id}`,
  )
  assert.equal(shared.statusCode, 204, shared.body)
  const sent = await send(subject, subject.ana, folder({ data: [NOTAS] }))
  assert.equal(sent.preview?.state, 'ready', JSON.stringify(sent.preview))
  const grants = grantsOf(subject.hub, subject.companyId)
  async function lake(person: Person, tables: string[]) {
    const current = tables.length > 0 ? { kind: 'TABLES', tables } : { kind: 'NONE' }
    const to = { kind: 'PERSON', personId: person.id }
    const set = await grants.lake(subject.ana, to, { ...NO_LAKE, bronze: current })
    assert.equal(set.statusCode, 204, set.body)
  }
  return { ...subject, davi, tableId: LakeTableId.parse(tableId), lake }
}

/** `notas` in the app's published data with one row, made as the lake's task makes it: by the publisher. */
async function planted(
  w: Pick<Awaited<ReturnType<typeof world>>, 'projectId' | 'companyId' | 'owner' | 'hub'>,
) {
  const schema = `"${dataSchema(ProjectId.parse(w.projectId))}"`
  function asPublisher(text: string) {
    return queryAsLogin(w.owner, publishLogin(w.companyId), w.hub.config.appLoginKey, text)
  }
  await asPublisher(`create table ${schema}.notas (nunota int)`)
  await asPublisher(`insert into ${schema}.notas values (4242)`)
}

/** What the app's code reads, as the run login both the Prévia and the published app run as. */
function asRun(w: Awaited<ReturnType<typeof world>>, text: string) {
  const { runLogin } = appLogin(ProjectId.parse(w.projectId))
  return queryAsLogin(w.owner, runLogin, w.hub.config.appLoginKey, text)
}

function open(w: Awaited<ReturnType<typeof world>>, person: Person) {
  return frameHandoff(w.hub, person, { host: PEDIDOS_PREVIA, binding: browser().hash })
}

function notReached(answer: Awaited<ReturnType<typeof open>>, message?: string) {
  assert.equal(answer.statusCode, 403, message ?? answer.body)
  assert.equal(Object(answer.json()).code, 'APP_DATA_NOT_REACHED')
}

test('a Prévia só abre para quem lê toda tabela do lago que o banco do app tem', async (t) => {
  const w = await world(t)
  assert.equal((await open(w, w.ana)).statusCode, 200, 'the owner reads every table')
  notReached(await open(w, w.davi))
  await w.lake(w.davi, [w.tableId])
  assert.equal((await open(w, w.davi)).statusCode, 200, 'granted, the Prévia opens')
})

test('tirada a tabela, a próxima chamada da sessão da Prévia é recusada', async (t) => {
  const w = await world(t)
  await w.lake(w.davi, [w.tableId])
  const { binding, hash } = browser()
  const made = await frameHandoff(w.hub, w.davi, { host: PEDIDOS_PREVIA, binding: hash })
  assert.equal(made.statusCode, 200, made.body)
  const code = String(new URL(String(Object(made.json()).location)).searchParams.get('code'))
  const redeemed = await redeem(w.hub, { host: PEDIDOS_PREVIA, code, binding })
  assert.equal(redeemed.statusCode, 201, redeemed.body)
  const session = String(Object(redeemed.json()).session)
  function check() {
    return w.hub.edge.inject({
      method: 'GET',
      url: `/api/app-sessions/current?host=${PEDIDOS_PREVIA}`,
      headers: { [APP_SESSION_HEADER]: session },
    })
  }
  assert.equal((await check()).statusCode, 200, 'granted, the call passes')
  await w.lake(w.davi, [])
  const after = await check()
  assert.equal(after.statusCode, 403, after.body)
  assert.equal(Object(after.json()).code, 'APP_DATA_NOT_REACHED')
})

test('a versão que não declara dado não abre a Prévia enquanto a publicada lê a tabela', async (t) => {
  const w = await world(t)
  const route = `${w.projects}/${w.projectId}/published-version`
  const published = await call(w.hub, w.ana, 'PUT', route, { number: 1 })
  assert.equal(published.statusCode, 200, published.body)
  await planted(w)
  const bare = await send(w, w.ana, folder({}))
  assert.equal(bare.preview?.state, 'ready', JSON.stringify(bare.preview))
  assert.deepEqual(await asRun(w, 'select nunota from notas'), [{ nunota: 4242 }])
  notReached(await open(w, w.davi))
})

test('uma tabela que o lago não marca mais fica só para quem lê todas', async (t) => {
  const w = await world(t)
  await w.hub.test.asOwner('delete from copies.lake_table where id = $1', [w.tableId])
  assert.equal((await open(w, w.ana)).statusCode, 200)
  notReached(await open(w, w.davi))
})

test('a sessão da conferência também pede toda tabela do banco do app', async (t) => {
  const w = await world(t)
  const route = `${w.projects}/${w.projectId}/published-version`
  assert.equal((await call(w.hub, w.ana, 'PUT', route, { number: 1 })).statusCode, 200)
  const conference = await opened(w, w.davi, folder({}))
  const answer = await w.hub.edge.inject({
    method: 'GET',
    url: `/api/app-sessions/current?host=${PEDIDOS}`,
    headers: { [APP_SESSION_HEADER]: conference.session },
  })
  assert.equal(answer.statusCode, 403, answer.body)
})

test('publicada a versão sem dado, a tabela que ficou no banco do app ainda fecha a Prévia', async (t) => {
  const w = await world(t)
  await planted(w)
  const route = `${w.projects}/${w.projectId}/published-version`
  assert.equal((await call(w.hub, w.ana, 'PUT', route, { number: 1 })).statusCode, 200)
  const second = await send(w, w.ana, folder({}))
  assert.equal(second.preview?.state, 'ready', JSON.stringify(second.preview))
  assert.equal((await call(w.hub, w.ana, 'PUT', route, { number: 2 })).statusCode, 200)
  const rows = await asRun(w, 'select nunota from notas')
  assert.deepEqual(rows, [{ nunota: 4242 }], 'no version reads notas, and the run login still does')
  const refused = await open(w, w.davi)
  notReached(refused, `${refused.body} while the run login reads ${JSON.stringify(rows)}`)
})

test('sem resposta do banco do app, a Prévia não abre para quem não lê tudo, e diz que o banco caiu', async (t) => {
  const w = await world(t)
  await planted(w)
  await w.lake(w.davi, [w.tableId])
  assert.equal((await open(w, w.davi)).statusCode, 200, 'granted, the Prévia opens')
  t.mock.method(w.hub.postgres.companyPostgres, 'readApp', () =>
    Promise.resolve({ kind: 'FAILED', code: 'APP_DATA_UNAVAILABLE' }),
  )
  assert.equal((await open(w, w.ana)).statusCode, 200, 'who reads every table asks no catalog')
  const silent = await open(w, w.davi)
  assert.equal(silent.statusCode, 503, silent.body)
  assert.equal(Object(silent.json()).code, 'APP_DATABASE_UNAVAILABLE')
})

test('antes da primeira rodada, a tabela que a publicada lê já fecha a Prévia sem dado', async (t) => {
  const w = await world(t)
  const route = `${w.projects}/${w.projectId}/published-version`
  const published = await call(w.hub, w.ana, 'PUT', route, { number: 1 })
  assert.equal(published.statusCode, 200, published.body)
  const bare = await send(w, w.ana, folder({}))
  assert.equal(bare.preview?.state, 'ready', JSON.stringify(bare.preview))
  notReached(await open(w, w.davi))
})

test('a rota do passe responde 403 com o código dos dados que a pessoa não alcança', async (t) => {
  const w = await world(t)
  const refused = await open(w, w.davi)
  assert.equal(refused.statusCode, 403, refused.body)
  assert.equal(Object(refused.json()).code, 'APP_DATA_NOT_REACHED')
})

test('a porta de dados do Construtor e a leitura dos agentes pedem tudo o que está no banco do app', async (t) => {
  const on = await builderDataOn(t)
  const dora = await memberOn(on.hub, on.companyId, DORA, 'developer')
  const rui = await memberOn(on.hub, on.companyId, RUI, 'admin')
  const given = await call(
    on.hub,
    on.ana,
    'PUT',
    `${on.projects}/${on.projectId}/people/${dora.id}`,
  )
  assert.equal(given.statusCode, 204, given.body)
  const signal = AbortSignal.timeout(20_000)
  const statement = { text: 'select nunota from notas' }
  function builder(person: Person, text = statement.text) {
    return on.data.read(on.ids(person), { text }, signal, null)
  }
  function agent(person: Person) {
    const { companyId, personId, projectId } = on.ids(person)
    const scope = { companyId, personId }
    return on.hub.apps.readAppData({ scope, projectId, statement, signal, thread: null })
  }
  assert.equal((await builder(dora, 'select 1')).kind, 'ROWS', 'with nothing there, Dora reads')
  await planted(on)
  assert.deepEqual(await builder(dora), { kind: 'REFUSED', code: 'NOT_FOUND' })
  await assert.rejects(agent(dora), { code: 'NOT_FOUND' })
  for (const answer of [await builder(rui), await agent(rui)]) {
    assert.ok(answer.kind === 'ROWS', JSON.stringify(answer))
    assert.deepEqual(answer.rows, [[4242]])
  }
})

test('o Membro não entra na Prévia', async (t) => {
  const w = await world(t)
  await planted(w)
  const caio = await memberOn(w.hub, w.companyId, CAIO, 'member')
  await w.lake(caio, [w.tableId])
  const reads = t.mock.method(w.hub.postgres.companyPostgres, 'readApp')
  const refused = await open(w, caio)
  assert.equal(refused.statusCode, 404, refused.body)
  assert.equal(Object(refused.json()).code, 'NOT_FOUND')
  assert.equal(reads.mock.callCount(), 0, 'refused before any query to the app database')

  // Davi, with the Prévia open, is made a member: the next call of the app is refused.
  await w.lake(w.davi, [w.tableId])
  const { binding, hash } = browser()
  const made = await frameHandoff(w.hub, w.davi, { host: PEDIDOS_PREVIA, binding: hash })
  assert.equal(made.statusCode, 200, made.body)
  const code = String(new URL(String(Object(made.json()).location)).searchParams.get('code'))
  const redeemed = await redeem(w.hub, { host: PEDIDOS_PREVIA, code, binding })
  assert.equal(redeemed.statusCode, 201, redeemed.body)
  const session = String(Object(redeemed.json()).session)
  function check() {
    return w.hub.edge.inject({
      method: 'GET',
      url: `/api/app-sessions/current?host=${PEDIDOS_PREVIA}`,
      headers: { [APP_SESSION_HEADER]: session },
    })
  }
  assert.equal((await check()).statusCode, 200, 'given Pedidos, the call passes')
  const demoted = await changeRoleOf(w.hub, w.ana, w.companyId, w.davi.id, 'member')
  assert.equal(demoted.statusCode, 200, demoted.body)
  const after = await check()
  assert.equal(after.statusCode, 403, after.body)
  assert.equal(Object(after.json()).code, 'APP_ACCESS_REFUSED')
})

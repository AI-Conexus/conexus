import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { CompanyId, ConnectionId, OperationId, PersonId, ProjectId, RunId } from '@conexus/hub-api'
import { chooserAt, versionAt } from '../access/test-principal.ts'
import { call } from '../identity/test-hub.ts'
import { changeRoleOf } from '../identity/test-library.ts'
import { operationLabel, TurnKey } from './public.ts'
import { appCalls } from './test-app-calls.ts'

const QUERY = 'SELECT COUNT(*) AS N FROM TSIEMP'

/** Empresa A with Sankhya linked and released to the Projeto, and Carla at the role. */
async function carlaOn(t: Parameters<typeof appCalls>[0], role: 'admin' | 'developer' | 'member') {
  const on = await appCalls(t)
  const matriz = ConnectionId.parse(await on.connect('Matriz'))
  await on.hub.test.asOwner(
    'update auth.member set role = $3 where company_id = $1 and user_id = $2',
    [on.companyId, on.carla.id, role],
  )
  function demoted() {
    return changeRoleOf(on.hub, on.ana, on.companyId, on.carla.id, 'developer')
  }
  const companyId = CompanyId.parse(on.companyId)
  const projectId = ProjectId.parse(on.projectId)
  const carla = {
    companyId,
    personId: PersonId.parse(on.carla.id),
    place: { kind: 'PROJECT', projectId },
  } as const
  function scope() {
    return chooserAt(carla, [matriz])
  }
  function versionOf(declared: Parameters<typeof versionAt>[1]) {
    return versionAt(carla, declared, [matriz])
  }
  function ask(operation: string, input: unknown = { page: 0 }, at = scope()) {
    return on.hub.connectors.assistant.read(at, {
      connectionId: matriz,
      turn: TurnKey.parse(randomUUID()),
      operation,
      input,
    })
  }
  function called() {
    return on.hub.lines.filter((line) => line.message === 'CONNECTOR_CALLED').length
  }
  const ids = { companyId, projectId, personId: PersonId.parse(on.carla.id) }
  return { ...on, matriz, scope, versionOf, ask, called, ids, demoted }
}

test('o papel na leitura: o Assistente de um Desenvolvedor não recebe leitura alguma, e a pedida é recusada com o nome do papel, sem pedido ao dublê', async (t) => {
  const on = await carlaOn(t, 'developer')
  const offered = await on.hub.connectors.assistant.connections(on.scope())
  assert.deepEqual(
    offered.flatMap((connection) => connection.reads),
    [],
  )
  const before = on.called()
  const refused = await on.ask('pedidos', { pagina: 1 })
  assert.deepEqual(refused, { kind: 'NOT_IN_ROLE', role: 'developer', operation: 'pedidos' })
  assert.equal(on.called(), before)
  const line = on.hub.lines.find((one) => one.message === 'CONNECTOR_READ_REFUSED')
  assert.equal(line?.fields.role, 'developer')
  assert.ok(!JSON.stringify(line?.fields).includes('page'))
})

test('o papel muda no meio da conversa: quem deixa de administrar tem a chamada seguinte recusada, também na versão que declara a leitura, e nada chega ao dublê', async (t) => {
  const on = await carlaOn(t, 'admin')
  const version = on.versionOf([
    { connectionId: on.matriz, operation: OperationId.parse('pedidos') },
  ])
  assert.notEqual((await on.ask('pedidos', { pagina: 1 })).kind, 'NOT_IN_ROLE')
  assert.notEqual((await on.ask('pedidos', { pagina: 1 }, version)).kind, 'NOT_IN_ROLE')
  const changed = await on.demoted()
  assert.equal(changed.statusCode, 200, changed.body)
  const before = on.called()
  const refused = { kind: 'NOT_IN_ROLE', role: 'developer', operation: 'pedidos' }
  assert.deepEqual(await on.ask('pedidos', { pagina: 1 }), refused)
  assert.deepEqual(await on.ask('pedidos', { pagina: 1 }, version), refused)
  assert.equal(on.called(), before)
})

test('o papel na leitura: no Builder de um Membro, a lista não traz leitura, e a leitura e a consulta livre dão NOT_IN_ROLE sem pedido ao dublê', async (t) => {
  const on = await carlaOn(t, 'member')
  const granted = await on.hub.connectors.builder.granted(on.ids)
  assert.deepEqual(
    granted.flatMap((connection) => connection.reads),
    [],
  )
  function read(operation: string, input: unknown) {
    return on.hub.connectors.builder.read(on.ids, {
      connectionId: on.matriz,
      personId: on.ids.personId,
      runId: RunId.parse(randomUUID()),
      operation,
      input,
    })
  }
  const before = on.called()
  assert.equal((await read('consultar', { sql: QUERY })).kind, 'NOT_IN_ROLE')
  assert.equal((await read('empresas', { page: 0 })).kind, 'NOT_IN_ROLE')
  assert.equal(on.called(), before)
})

test('a prova do caderno pelo papel: um Desenvolvedor grava e lê o caderno com NOT_IN_ROLE, e o dublê não recebe a consulta', async (t) => {
  const on = await carlaOn(t, 'developer')
  const before = on.called()
  const saved = await on.hub.connectors.builder.saveNote(on.ids, {
    connectionId: on.matriz,
    personId: on.ids.personId,
    runId: RunId.parse(randomUUID()),
    concept: 'Empresa',
    mapping: 'TSIEMP guarda as empresas',
    provingQuery: QUERY,
  })
  assert.equal(saved.kind, 'NOT_IN_ROLE')
  assert.equal(on.called(), before)
  const notes = await on.hub.connectors.builder.notes(on.ids, on.matriz)
  assert.equal(Object(notes).kind, 'NOT_IN_ROLE')
})

test('o funil: a versão lê só o que declara: rodada por quem administra, a que não declarou consultar recebe NOT_IN_ROLE com o papel, sem pedido ao dublê', async (t) => {
  const on = await carlaOn(t, 'admin')
  const declared = [{ connectionId: on.matriz, operation: OperationId.parse('pedidos') }]
  const version = on.versionOf(declared)
  const before = on.called()
  const free = await on.ask('consultar', { sql: QUERY }, version)
  assert.deepEqual(free, { kind: 'NOT_IN_ROLE', role: 'admin', operation: 'consultar' })
  assert.equal(on.called(), before)
  assert.notEqual((await on.ask('pedidos', { pagina: 1 }, version)).kind, 'NOT_IN_ROLE')
  const [connection] = await on.hub.connectors.assistant.connections(version)
  assert.deepEqual(
    connection?.reads.map((read) => read.operation),
    ['pedidos'],
  )
})

test('publicar pelo papel: um Desenvolvedor não publica o app que lê um conector, e o dono publica', async (t) => {
  const on = await appCalls(t, { declared: [{ connector: 'sankhya', operations: ['empresas'] }] })
  await on.connect('Matriz')
  await on.hub.test.asOwner('update apps.app set published_version_id = null')
  await on.hub.test.asOwner(
    "update auth.member set role = 'developer' where company_id = $1 and user_id = $2",
    [on.companyId, on.bruno.id],
  )
  const project = `/api/companies/${on.companyId}/projects/${on.projectId}`
  assert.equal(
    (await call(on.hub, on.ana, 'PUT', `${project}/people/${on.bruno.id}`)).statusCode,
    204,
  )
  const route = `${project}/published-version`
  const refused = await call(on.hub, on.bruno, 'PUT', route, { number: 1 })
  assert.equal(refused.statusCode, 409, refused.body)
  assert.equal(Object(refused.json()).code, 'NOT_IN_ROLE')
  assert.equal(Object(refused.json()).operation, operationLabel('sankhya', 'empresas'))
  const [none] = await on.hub.test.asOwner('select published_version_id from apps.app')
  assert.equal(Object(none).published_version_id, null)
  assert.equal((await call(on.hub, on.ana, 'PUT', route, { number: 1 })).statusCode, 200)
})

test('o caderno do agente segue o papel de quem roda, mesmo sem declarar consultar: quem administra lê; quem deixa de administrar, NOT_IN_ROLE', async (t) => {
  const on = await carlaOn(t, 'admin')
  const version = on.versionOf([
    { connectionId: on.matriz, operation: OperationId.parse('pedidos') },
  ])
  const notes = await on.hub.connectors.assistant.notes(version, on.matriz)
  assert.notEqual(Object(notes).kind, 'NOT_IN_ROLE')
  assert.deepEqual(await on.hub.connectors.assistant.notebooks(version), [on.matriz])
  assert.equal((await on.demoted()).statusCode, 200)
  const refused = await on.hub.connectors.assistant.notes(version, on.matriz)
  assert.deepEqual(refused, { kind: 'NOT_IN_ROLE', role: 'developer', operation: 'consultar' })
  assert.deepEqual(await on.hub.connectors.assistant.notebooks(version), [])
})

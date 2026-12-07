import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ConnectionId } from '@conexus/hub-api'
import { completeOf, consentAt, googleAgendaOn, startOf, testOf } from './test-connections.ts'

const AGENDA = { connector: 'google-agenda', name: 'Agenda da loja' }
type On = Awaited<ReturnType<typeof googleAgendaOn>>

async function link(on: On, body: object = AGENDA) {
  const started = await startOf(on.hub, on.ana, on.companyId, body)
  const back = await consentAt(Object(started.json()).url)
  const linked = await completeOf(on.hub, on.ana, on.companyId, back.signInId, { code: back.code })
  assert.equal(linked.statusCode, 200, linked.body)
  return Object(linked.json())
}

async function tested(on: On, connectionId: ConnectionId) {
  return Object((await testOf(on.hub, on.ana, on.base, connectionId)).json())
}

test('ligar mostra o endereço da conta, e Testar diz que funciona', async (t) => {
  const on = await googleAgendaOn(t)
  const { result, connection } = await link(on)
  assert.equal(result, 'LINKED')
  assert.deepEqual(connection.account, { label: 'conta3@example.com' })
  assert.equal((await tested(on, ConnectionId.parse(connection.id))).result, 'WORKING')
})

test('sem a caixa da agenda, Testar nomeia Eventos com o motivo do Google; conectar de novo resolve', async (t) => {
  const on = await googleAgendaOn(t)
  on.fake.switches.boxUnticked = true
  const { connection } = await link(on)
  const id = ConnectionId.parse(connection.id)
  const refused = await tested(on, id)
  assert.notEqual(refused.result, 'WORKING')
  const shown = JSON.stringify(refused)
  assert.ok(shown.includes('Eventos'), shown)
  assert.ok(shown.includes('Request had insufficient authentication scopes.'), shown)
  on.fake.switches.boxUnticked = false
  const again = await link(on, { connectionId: id })
  assert.equal(again.result, 'LINKED')
  assert.equal(again.connection.id, id)
  assert.equal((await tested(on, id)).result, 'WORKING')
})

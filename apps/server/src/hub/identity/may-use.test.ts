import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, ConnectionId, ConnectorId, OperationId } from '@conexus/hub-api'
import { grantsOf, OTHER_READ, READ, usesOn, WRITE } from '../access/test-grants.ts'
import { appCalls } from '../connectors/test-app-calls.ts'
import type { Speaker } from './public.ts'
import { memberOn } from './test-library.ts'

async function companyOn(t: Parameters<typeof appCalls>[0]) {
  const on = await appCalls(t)
  const connectionId = await on.connect('Matriz')
  const dora = await memberOn(
    on.hub,
    on.companyId,
    { name: 'Dora Reis', email: 'dora@example.test' },
    'developer',
  )
  return { ...on, connectionId, dora }
}

test('nasce fechado: sem acesso, só dono e administrador usam a ligação', async (t) => {
  const on = await companyOn(t)
  const at = { companyId: on.companyId, connectionId: on.connectionId }
  const all = { [READ]: true, [OTHER_READ]: true, [WRITE]: true }
  const none = { [READ]: false, [OTHER_READ]: false, [WRITE]: false }
  assert.deepEqual(await usesOn(on.hub, { ...at, person: on.ana, role: 'owner' }), all)
  assert.deepEqual(await usesOn(on.hub, { ...at, person: on.bruno, role: 'admin' }), all)
  assert.deepEqual(await usesOn(on.hub, { ...at, person: on.dora, role: 'developer' }), none)
  assert.deepEqual(await usesOn(on.hub, { ...at, person: on.carla, role: 'member' }), none)
})

test('o agente usa o que declara e o que quem roda alcança', async (t) => {
  const on = await companyOn(t)
  const at = { companyId: on.companyId, connectionId: on.connectionId }
  await grantsOf(on.hub, on.companyId).set(
    on.ana,
    { kind: 'PERSON', personId: on.carla.id },
    on.connectionId,
    { kind: 'READ' },
  )
  const declared = [READ, WRITE]
  assert.deepEqual(
    await usesOn(on.hub, { ...at, person: on.ana, role: 'owner' }, undefined, declared),
    { [READ]: true, [OTHER_READ]: false, [WRITE]: true },
  )
  assert.deepEqual(
    await usesOn(on.hub, { ...at, person: on.carla, role: 'member' }, undefined, declared),
    { [READ]: true, [OTHER_READ]: false, [WRITE]: false },
  )
})

test('a versão publicada usa o que declara, sem papel de ninguém', async (t) => {
  const on = await companyOn(t)
  const connectionId = ConnectionId.parse(on.connectionId)
  const version: Speaker = {
    kind: 'VERSION',
    declared: [{ connectionId, operation: OperationId.parse(READ) }],
  }
  function target(operation: string) {
    return {
      connectionId,
      connectorId: ConnectorId.parse('sankhya'),
      operationId: OperationId.parse(operation),
    }
  }
  const company = CompanyId.parse(on.companyId)
  assert.equal(await on.hub.identity.mayUse(company, version, target(READ)), true)
  assert.equal(await on.hub.identity.mayUse(company, version, target(OTHER_READ)), false)
})

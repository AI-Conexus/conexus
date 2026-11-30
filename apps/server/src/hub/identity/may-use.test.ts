import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, ConnectionId, ConnectorId, OperationId, PersonId, Role } from '@conexus/hub-api'
import type { Speaker, Target } from './public.ts'
import { mayUse, mayUseEach, personOf, withinVersion } from './public.ts'

const COMPANY = CompanyId.parse('a'.repeat(32))
const PERSON = PersonId.parse('person-ana')
const CONNECTION = ConnectionId.parse('0b6f6c1e-9d3a-4f5e-8a55-0f2a1c9d7e11')

function target(operation: string): Target {
  return {
    connectionId: CONNECTION,
    connectorId: ConnectorId.parse('sankhya'),
    operationId: OperationId.parse(operation),
  }
}

const DECLARED = [{ connectionId: CONNECTION, operation: OperationId.parse('pedidos') }]
const ASKED = [target('pedidos'), target('clientes')]

test('conector: a pessoa usa só como dono ou administrador; desenvolvedor e membro são recusados', async () => {
  const answers = await Promise.all(
    Role.options.map(async (role) => [
      role,
      await mayUseEach(COMPANY, personOf(PERSON, role), ASKED),
    ]),
  )
  assert.deepEqual(Object.fromEntries(answers), {
    owner: [true, true],
    admin: [true, true],
    developer: [false, false],
    member: [false, false],
  })
})

test('conector: o agente usa o que declara, e só quando quem roda é dono ou administrador', async () => {
  const answers = await Promise.all(
    Role.options.map(async (role) => [
      role,
      await mayUseEach(COMPANY, withinVersion(personOf(PERSON, role), DECLARED), ASKED),
    ]),
  )
  assert.deepEqual(Object.fromEntries(answers), {
    owner: [true, false],
    admin: [true, false],
    developer: [false, false],
    member: [false, false],
  })
})

test('conector: a versão publicada usa o que declara, sem papel de ninguém', async () => {
  const version: Speaker = { kind: 'VERSION', declared: DECLARED }
  assert.equal(await mayUse(COMPANY, version, target('pedidos')), true)
  assert.equal(await mayUse(COMPANY, version, target('clientes')), false)
})

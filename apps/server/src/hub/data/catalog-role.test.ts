import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Catalog, OperationId, PersonId } from '@conexus/hub-api'
import type { Place, Principal } from '../access/public.ts'
import { readerAt, versionAt } from '../access/test-principal.ts'
import { changeRoleOf, memberOn } from '../identity/test-library.ts'
import type { CompanyOn } from './test-company.ts'
import { rolesWorld } from './test-company.ts'

const BIA = { name: 'Bia Reis', email: 'bia@example.test' }

function scopeOf(on: CompanyOn, personId: PersonId, place: Place) {
  return readerAt({ companyId: on.companyId, personId, place })
}

async function systemsOf(on: CompanyOn, scope: Principal) {
  return Catalog.parse(await on.hub.data(scope, { thread: null }).describe()).systems
}

function readsOf(
  systems: readonly { connection: string; reads: readonly { operation: string }[] }[],
) {
  return systems.flatMap(({ connection, reads }) =>
    reads.map(({ operation }) => `${connection}:${operation}`),
  )
}

function grantSankhya(on: CompanyOn) {
  return on.hub.connectors.grants.grant({
    ...{ companyId: on.companyId, person: { id: on.anaId } },
    ...{ projectId: on.projectId, connectionId: on.connectionId },
  })
}

test('o catálogo de quem administra traz o sistema com as leituras; o do membro não traz sistema (1138)', async (t) => {
  const w = await rolesWorld(t)
  const place = { kind: 'COMPANY' } as const
  const systems = await systemsOf(w.on, scopeOf(w.on, w.brunoId, place))
  assert.deepEqual(
    systems.map(({ connector }) => connector),
    ['sankhya'],
  )
  assert.ok(readsOf(systems).includes(`${w.on.connectionId}:pedidos`))
  assert.deepEqual(await systemsOf(w.on, scopeOf(w.on, w.carlaId, place)), [])
})

test('o catálogo e as ferramentas do Assistente nomeiam as mesmas leituras', async (t) => {
  const w = await rolesWorld(t)
  const admin = await memberOn(w.on.hub, w.on.companyId, BIA, 'admin')
  for (const person of [w.on.anaId, PersonId.parse(admin.id), w.brunoId, w.carlaId]) {
    const scope = scopeOf(w.on, person, { kind: 'COMPANY' })
    const tools = await w.on.hub.connectors.assistant.connections(scope)
    const offered = tools.map(({ connectionId, reads }) => ({ connection: connectionId, reads }))
    assert.deepEqual(
      new Set(readsOf(await systemsOf(w.on, scope))),
      new Set(readsOf(offered)),
      person,
    )
  }
})

test('o papel se lê a cada pergunta: quem deixa de administrar não recebe mais o sistema', async (t) => {
  const w = await rolesWorld(t)
  const scope = scopeOf(w.on, w.brunoId, { kind: 'COMPANY' })
  assert.equal((await systemsOf(w.on, scope)).length, 1)
  const changed = await changeRoleOf(w.on.hub, w.on.ana, w.on.companyId, w.brunoId, 'developer')
  assert.equal(changed.statusCode, 200, changed.body)
  assert.deepEqual(await systemsOf(w.on, scope), [])
})

test('no Projeto, o sistema chega só depois de liberado', async (t) => {
  const w = await rolesWorld(t)
  const place = { kind: 'PROJECT', projectId: w.on.projectId } as const
  const scope = scopeOf(w.on, w.brunoId, place)
  assert.deepEqual(await systemsOf(w.on, scope), [])
  await grantSankhya(w.on)
  assert.ok(readsOf(await systemsOf(w.on, scope)).includes(`${w.on.connectionId}:pedidos`))
})

test('declara dentro do papel: o catálogo do agente é o declarado ∩ o papel de quem roda; vazio sem leitura', async (t) => {
  const w = await rolesWorld(t)
  await grantSankhya(w.on)
  const declared = [{ connectionId: w.on.connectionId, operation: OperationId.parse('pedidos') }]
  for (const [person, reads] of [
    [w.brunoId, [`${w.on.connectionId}:pedidos`]],
    [w.carlaId, []],
  ] as const) {
    const scope = versionAt(
      {
        companyId: w.on.companyId,
        personId: person,
        place: { kind: 'PROJECT', projectId: w.on.projectId },
      },
      declared,
      [w.on.connectionId],
    )
    assert.deepEqual(readsOf(await systemsOf(w.on, scope)), reads, person)
  }
})

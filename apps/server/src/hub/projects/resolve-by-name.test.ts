import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, plantCompany } from '../../platform/identity/test-library.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { CARLA, call, personOn, post } from '../../testing/test-hub.ts'
import { companyWithMember } from './test-company-with-member.ts'

/** What an answer says to its reader: the body without the request's own id. */
async function said(hub: Hub, who: Person, url: string) {
  const response = await call(hub, who, 'GET', url)
  const { traceId, ...body } = Object(response.json())
  return { status: response.statusCode, body }
}

async function outsiders(hub: Hub) {
  const carla = await personOn(hub, CARLA)
  await plantCompany(hub.test, carla.id, 'Outra Empresa', 'outra-empresa')
  const central = await personOn(hub, {
    name: 'Central',
    email: 'central@example.test',
    role: 'admin',
  })
  return [carla, central]
}

test('a company reads by its nickname as it reads by its id, for each of its people', async (t) => {
  const { hub, ana, bruno, companyId } = await companyWithMember(t, 'developer')
  const byId = `/api/companies/${companyId}`
  const nickname = Object((await call(hub, ana, 'GET', byId)).json()).company.nickname
  const byNickname = `/api/companies/by-nickname/${nickname}`
  for (const person of [ana, bruno]) {
    const named = await said(hub, person, byNickname)
    assert.equal(named.status, 200)
    assert.deepEqual(named, await said(hub, person, byId))
    assert.equal(Object(named.body).company.id, companyId)
  }
})

test('a nickname of a company that is not theirs is not found, as one nobody took', async (t) => {
  const { hub, ana, companyId } = await companyWithMember(t)
  const read = await call(hub, ana, 'GET', `/api/companies/${companyId}`)
  const nickname = Object(read.json()).company.nickname
  for (const outsider of await outsiders(hub)) {
    const theirs = await said(hub, outsider, `/api/companies/by-nickname/${nickname}`)
    assert.equal(theirs.status, 404)
    assert.deepEqual(theirs, await said(hub, outsider, `/api/companies/${companyId}`))
    assert.deepEqual(theirs, await said(hub, outsider, '/api/companies/by-nickname/ninguem'))
  }
  const unknown = await call(hub, ana, 'GET', '/api/companies/by-nickname/ninguem')
  assert.deepEqual([unknown.statusCode, codeOf(unknown)], [404, 'NOT_FOUND'])
})

test('a Projeto reads by its address name as it reads by its id', async (t) => {
  const { hub, ana, bruno, projects } = await companyWithMember(t, 'developer')
  const made = await post(hub, bruno, projects, { name: 'Ação & Vendas' })
  const { id, addressName } = Object(made.json()).project
  assert.equal(addressName, 'acao-vendas')
  for (const person of [ana, bruno]) {
    const named = await said(hub, person, `${projects}/by-name/acao-vendas`)
    assert.equal(named.status, 200)
    assert.deepEqual(named, await said(hub, person, `${projects}/${id}`))
  }
})

// The Hub's lists link a Projeto by the name its page reads (#2136, U6).
test('a Projeto in the list carries the address name its read by name takes', async (t) => {
  const { hub, ana, projects } = await companyWithMember(t)
  await post(hub, ana, projects, { name: 'Ação & Vendas' })
  const listed = Object((await call(hub, ana, 'GET', projects)).json()).projects
  assert.deepEqual(
    listed.map((row: { addressName: string | null }) => row.addressName),
    ['acao-vendas'],
  )
  const named = await said(hub, ana, `${projects}/by-name/${listed[0].addressName}`)
  assert.equal(Object(named.body).project.id, listed[0].id)
})

test('a Projeto by name is not found for who cannot read it by id, and for a name no Projeto has', async (t) => {
  const { hub, ana, bruno, projects } = await companyWithMember(t, 'developer')
  const made = await post(hub, ana, projects, { name: 'Pedidos' })
  const byId = `${projects}/${Object(made.json()).project.id}`
  const byName = `${projects}/by-name/pedidos`
  // Bruno is a developer of the company who was not given this Projeto.
  for (const stranger of [bruno, ...(await outsiders(hub))]) {
    const answer = await said(hub, stranger, byName)
    assert.equal(answer.status, 404)
    assert.deepEqual(answer, await said(hub, stranger, byId))
  }
  const unknown = await call(hub, ana, 'GET', `${projects}/by-name/estoque`)
  assert.deepEqual([unknown.statusCode, codeOf(unknown)], [404, 'NOT_FOUND'])
})

test('one address name in two companies reads each company’s own Projeto', async (t) => {
  const { hub, ana, companyId, projects } = await companyWithMember(t)
  const other = await plantCompany(hub.test, ana.id, 'Empresa B', 'empresa-b')
  const mine = await post(hub, ana, projects, { name: 'Pedidos' })
  const theirs = await post(hub, ana, `/api/companies/${other}/projects`, { name: 'Pedidos' })
  for (const [company, made] of [
    [companyId, mine],
    [other, theirs],
  ] as const) {
    const named = await said(hub, ana, `/api/companies/${company}/projects/by-name/pedidos`)
    assert.equal(Object(named.body).project.id, Object(made.json()).project.id)
  }
})

// `/projects/{projectId}/people` is a route too: the name wins its place after `by-name`.
test('a Projeto named like a route under a Projeto still reads by its name', async (t) => {
  const { hub, ana, projects } = await companyWithMember(t)
  const made = await post(hub, ana, projects, { name: 'People' })
  const named = await said(hub, ana, `${projects}/by-name/people`)
  assert.equal(Object(named.body).project.id, Object(made.json()).project.id)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { companyWithMember } from '../projects/test-company-with-member.ts'
import type { Hub } from './test-hub.ts'
import { CARLA, call, id, post } from './test-hub.ts'
import { libraryCall, memberOn } from './test-library.ts'

const HAS_PERMISSION = '/api/auth/organization/has-permission'

/** A role of the company's own whose stored row says what it holds, as a migration or an old base could leave it. */
async function plantRole(hub: Hub, companyId: string, role: string, permission: object) {
  await hub.test.asOwner(
    `insert into auth.organization_role (id, company_id, role, permission, label, created_at)
      values ($1, $2, $3, $4, $3, now())`,
    [id(), companyId, role, JSON.stringify(permission)],
  )
}

test('um resolvedor: a linha gravada do papel próprio decide igual na rota da biblioteca e nas do Hub', async (t) => {
  const { hub, bruno, companyId, projects } = await companyWithMember(t)
  await plantRole(hub, companyId, 'gerente', { project: ['create', 'delete'] })
  await plantRole(hub, companyId, 'leitor', { assistant: ['ask'] })
  const carla = await memberOn(hub, companyId, CARLA, 'gerente')
  const davi = await memberOn(
    hub,
    companyId,
    { name: 'Davi', email: 'davi@example.test' },
    'leitor',
  )
  async function library(person: typeof carla, permissions: object) {
    const reply = await libraryCall(hub, person, {
      method: 'POST',
      url: HAS_PERMISSION,
      body: { organizationId: companyId, permissions },
    })
    assert.equal(reply.statusCode, 200, reply.body)
    return Object(reply.json()).success
  }

  const made = await post(hub, bruno, projects, { name: 'Pedidos' })
  assert.equal(made.statusCode, 201, made.body)
  const { project } = Object(made.json())
  assert.equal(await library(carla, { project: ['delete'] }), true)
  const read = await call(hub, carla, 'GET', `${projects}/${project.id}`)
  assert.equal(Object(read.json()).project.mayDelete, true, read.body)
  const deleted = await call(hub, carla, 'DELETE', `${projects}/${project.id}`, { name: 'Pedidos' })
  assert.equal(deleted.statusCode, 204, deleted.body)

  assert.equal(await library(davi, { project: ['create'] }), false)
  const refused = await post(hub, davi, projects, { name: 'Vendas' })
  assert.equal(refused.statusCode, 404, refused.body)
})

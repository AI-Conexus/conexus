import assert from 'node:assert/strict'
import { test } from 'node:test'
import { companyWithMember } from '../../modules/projects/test-company-with-member.ts'
import { CARLA, call, post } from '../../testing/test-hub.ts'
import { libraryCall, memberOn } from './test-library.ts'

const HAS_PERMISSION = '/api/auth/organization/has-permission'

test('um resolvedor: para cada papel, a rota da biblioteca e as do Hub respondem igual se apaga um Projeto', async (t) => {
  const { hub, ana, bruno, companyId, projects } = await companyWithMember(t)
  const admin = await memberOn(hub, companyId, CARLA, 'admin')
  const developer = await memberOn(
    hub,
    companyId,
    { name: 'Dora Reis', email: 'dora@example.test' },
    'developer',
  )
  const made = await post(hub, ana, projects, { name: 'Pedidos' })
  assert.equal(made.statusCode, 201, made.body)
  const url = `${projects}/${Object(made.json()).project.id}`
  const given = await call(hub, ana, 'PUT', `${url}/people/${developer.id}`)
  assert.equal(given.statusCode, 204, given.body)
  for (const [person, deletes] of [
    [ana, true],
    [admin, true],
    [developer, false],
    [bruno, false],
  ] as const) {
    const library = await libraryCall(hub, person, {
      method: 'POST',
      url: HAS_PERMISSION,
      body: { organizationId: companyId, permissions: { project: ['delete'] } },
    })
    assert.equal(Object(library.json()).success, deletes, library.body)
    const read = await call(hub, person, 'GET', url)
    if (person === bruno) assert.equal(read.statusCode, 404, 'a member enters no Projeto')
    else assert.equal(Object(read.json()).project.mayDelete, deletes, read.body)
  }
  const refused = await call(hub, bruno, 'DELETE', url, { name: 'Pedidos' })
  assert.equal(refused.statusCode, 404, refused.body)
  const deleted = await call(hub, admin, 'DELETE', url, { name: 'Pedidos' })
  assert.equal(deleted.statusCode, 204, deleted.body)
})

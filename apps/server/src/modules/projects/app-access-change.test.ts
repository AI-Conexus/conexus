import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../platform/identity/test-library.ts'
import { call } from '../../testing/test-hub.ts'
import { accessBody, appCompany } from './test-app-company.ts'

test('um membro entra num app sem papéis com o papel nulo, e quem tem todos os papéis ganha um', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, bruno, projects, access } = c
  async function listed(at: string) {
    return Object((await call(hub, ana, 'GET', at)).json())
  }
  const estoqueId = await c.projectNamed('Estoque')
  await c.release(estoqueId)
  const estoque = `${projects}/${estoqueId}/access`
  const added = await call(hub, ana, 'PUT', `${estoque}/${bruno.id}`, accessBody(null))
  assert.equal(added.statusCode, 200, added.body)
  assert.deepEqual(
    (await listed(estoque)).people.map((row: { personId: string }) => row.personId),
    [bruno.id],
  )

  // A row from before the list holds every role until one is chosen.
  assert.equal(
    (await call(hub, ana, 'PUT', `${access}/${bruno.id}`, accessBody('vendedor'))).statusCode,
    200,
  )
  await hub.test.asOwner(
    'update projects.app_access set role = null, every_role = true where project_id = $1',
    [c.projectId],
  )
  const chosen = accessBody('gerente', { role: null, everyRole: true })
  const narrowed = await call(hub, ana, 'PUT', `${access}/${bruno.id}`, chosen)
  assert.equal(narrowed.statusCode, 200, narrowed.body)
  const { role, everyRole } = Object(narrowed.json()).person
  assert.deepEqual([role, everyRole], ['gerente', false])

  // Leaving is another operation, and nobody is given every role.
  const seen = { role: 'gerente' }
  for (const wanted of [null, { role: null, everyRole: true }]) {
    const body = { from: accessBody(null, seen).from, set: { access: wanted } }
    const refusedWrite = await call(hub, ana, 'PUT', `${access}/${bruno.id}`, body)
    assert.deepEqual([refusedWrite.statusCode, codeOf(refusedWrite)], [400, 'REQUEST_MALFORMED'])
  }
  assert.equal((await listed(access)).people[0].role, 'gerente')
})

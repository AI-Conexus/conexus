import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CREATE_ROLE, codeOf, DELETE_ROLE, libraryCall, UPDATE_ROLE } from './test-library.ts'
import { ATENDENTE, createRole, roles, updateRole, world } from './test-roles.ts'

test('o corpo que o gancho não lê é recusado, não deixado passar: criar sem additionalFields dá 400, não 503, e nenhuma linha', async (t) => {
  const w = await world(t)
  const before = await roles(w)
  const create = await libraryCall(w.hub, w.ana, {
    method: 'POST',
    url: CREATE_ROLE,
    body: {
      organizationId: w.companyId,
      role: 'Atendente',
      permission: { member: ['delete'], invitation: ['create'] },
    },
  })
  assert.deepEqual([create.statusCode, codeOf(create)], [400, 'ROLE_REQUEST_INVALID'])
  const update = await libraryCall(w.hub, w.ana, {
    method: 'POST',
    url: UPDATE_ROLE,
    body: { organizationId: w.companyId, data: { permission: {} } },
  })
  assert.equal(update.statusCode, 400)
  const remove = await libraryCall(w.hub, w.ana, {
    method: 'POST',
    url: DELETE_ROLE,
    body: { organizationId: w.companyId },
  })
  assert.equal(remove.statusCode, 400)
  assert.deepEqual(await roles(w), before)
})

test('mudar o rótulo de um papel próprio: não toma o nome de um papel fixo, como a criação, e nada muda', async (t) => {
  const w = await world(t)
  await createRole(w, w.ana, ATENDENTE)
  const before = await roles(w)
  for (const label of ['Dono', 'Administrador', 'Desenvolvedor', 'Membro', ' dono ']) {
    const response = await updateRole(w, w.admin, 'atendente', {}, { label })
    assert.deepEqual(
      [response.statusCode, codeOf(response)],
      [400, 'ROLE_NAME_IS_ALREADY_TAKEN'],
      label,
    )
  }
  assert.deepEqual(await roles(w), before)
  const fine = await updateRole(w, w.admin, 'atendente', {}, { label: 'Atendente da loja' })
  assert.equal(fine.statusCode, 200, fine.body)
})

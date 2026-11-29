import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  codeOf,
  inviteMember,
  libraryCall,
  memberIdOf,
  UPDATE_MEMBER_ROLE,
} from './test-library.ts'
import { ATENDENTE, createRole, deleteRole, roles, world } from './test-roles.ts'

test('apagar um papel: em uso por uma pessoa ou por um convite aberto não apaga, um convite vencido não conta; sem ninguém apaga e a lista não o traz', async (t) => {
  const w = await world(t)
  await createRole(w, w.ana, ATENDENTE)
  async function give(role: string) {
    return libraryCall(w.hub, w.ana, {
      method: 'POST',
      url: UPDATE_MEMBER_ROLE,
      body: {
        memberId: await memberIdOf(w.hub, w.companyId, w.bruno.id),
        role,
        organizationId: w.companyId,
      },
    })
  }
  assert.equal((await give('atendente')).statusCode, 200)
  const refused = await deleteRole(w, w.ana, 'atendente')
  assert.deepEqual([refused.statusCode, codeOf(refused)], [400, 'ROLE_IS_ASSIGNED_TO_MEMBERS'])
  assert.equal((await give('member')).statusCode, 200)

  const invited = await inviteMember(w.hub, w.ana, {
    email: 'davi@example.test',
    role: 'atendente',
    organizationId: w.companyId,
  })
  assert.equal(invited.statusCode, 200, invited.body)
  const held = await deleteRole(w, w.ana, 'atendente')
  assert.deepEqual([held.statusCode, codeOf(held)], [400, 'ROLE_HELD_BY_INVITATION'])
  assert.ok((await roles(w)).some((one) => one.role === 'atendente'))

  await w.hub.test.asOwner(
    `update auth.invitation set expires_at = now() - interval '1 minute' where company_id = $1`,
    [w.companyId],
  )
  const deleted = await deleteRole(w, w.ana, 'atendente')
  assert.equal(deleted.statusCode, 200, deleted.body)
  assert.equal(
    (await roles(w)).some((one) => one.role === 'atendente'),
    false,
  )
  const again = await deleteRole(w, w.ana, 'atendente')
  assert.deepEqual([again.statusCode, codeOf(again)], [400, 'ROLE_NOT_FOUND'])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  codeOf,
  inviteMember,
  libraryCall,
  memberIdOf,
  UPDATE_MEMBER_ROLE,
} from './test-library.ts'
import { world } from './test-roles.ts'

const INVITEE = 'davi@example.test'

test('um papel só por pessoa: uma lista de papéis ao mudar ou convidar é recusada, e nada é gravado nem enviado', async (t) => {
  const w = await world(t)
  const memberId = await memberIdOf(w.hub, w.companyId, w.bruno.id)
  for (const role of ['member,developer', ['member', 'developer']]) {
    const change = await libraryCall(w.hub, w.admin, {
      method: 'POST',
      url: UPDATE_MEMBER_ROLE,
      body: { memberId, role, organizationId: w.companyId },
    })
    assert.deepEqual([change.statusCode, codeOf(change)], [400, 'ROLE_LIST_REFUSED'])
  }
  assert.deepEqual(
    await w.hub.test.asOwner('select role from auth.member where user_id = $1', [w.bruno.id]),
    [{ role: 'member' }],
  )
  const invite = await inviteMember(w.hub, w.admin, {
    email: INVITEE,
    role: 'member,developer',
    organizationId: w.companyId,
  })
  assert.deepEqual([invite.statusCode, codeOf(invite)], [400, 'ROLE_LIST_REFUSED'])
  assert.deepEqual(await w.hub.test.asOwner('select id from auth.invitation'), [])
  assert.equal(w.hub.mail.sent.length, 0)
})

test('um nome fora dos quatro papéis: a biblioteca recusa a troca e o convite', async (t) => {
  const w = await world(t)
  const memberId = await memberIdOf(w.hub, w.companyId, w.bruno.id)
  const change = await libraryCall(w.hub, w.ana, {
    method: 'POST',
    url: UPDATE_MEMBER_ROLE,
    body: { memberId, role: 'atendente', organizationId: w.companyId },
  })
  assert.deepEqual([change.statusCode, codeOf(change)], [400, 'ROLE_NOT_FOUND'])
  const invite = await inviteMember(w.hub, w.ana, {
    email: INVITEE,
    role: 'atendente',
    organizationId: w.companyId,
  })
  assert.equal(invite.statusCode, 400, invite.body)
  assert.deepEqual(await w.hub.test.asOwner('select id from auth.invitation'), [])
})

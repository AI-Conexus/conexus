import assert from 'node:assert/strict'
import { test } from 'node:test'
import { call } from '../../testing/test-hub.ts'
import { codeOf, inviteMember } from './test-library.ts'
import { world } from './test-roles.ts'

const INVITEE = 'davi@example.test'

test('um papel só por pessoa: uma lista de papéis ao mudar ou convidar é recusada, e nada é gravado nem enviado', async (t) => {
  const w = await world(t)
  const bruno = `/api/companies/${w.companyId}/members/${w.bruno.id}`
  for (const role of ['member,developer', ['member', 'developer']]) {
    const body = { from: { role: 'member' }, set: { role } }
    const change = await call(w.hub, w.admin, 'PUT', bruno, body)
    assert.deepEqual([change.statusCode, codeOf(change)], [400, 'REQUEST_MALFORMED'])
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

test('um nome fora dos quatro papéis: a troca e o convite são recusados', async (t) => {
  const w = await world(t)
  const bruno = `/api/companies/${w.companyId}/members/${w.bruno.id}`
  const body = { from: { role: 'member' }, set: { role: 'atendente' } }
  const change = await call(w.hub, w.ana, 'PUT', bruno, body)
  assert.deepEqual([change.statusCode, codeOf(change)], [400, 'REQUEST_MALFORMED'])
  const invite = await inviteMember(w.hub, w.ana, {
    email: INVITEE,
    role: 'atendente',
    organizationId: w.companyId,
  })
  assert.equal(invite.statusCode, 400, invite.body)
  assert.deepEqual(await w.hub.test.asOwner('select id from auth.invitation'), [])
})

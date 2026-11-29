import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Person } from './test-hub.ts'
import { personOn } from './test-hub.ts'
import {
  acceptInvitation,
  codeOf,
  inviteMember,
  libraryCall,
  mailed,
  memberIdOf,
  plantCompany,
  UPDATE_MEMBER_ROLE,
} from './test-library.ts'
import { ATENDENTE, createRole, deleteRole, roles, updateRole, world } from './test-roles.ts'

const INVITEE = 'davi@example.test'

test('papel próprio no membro: dá-se e tira-se como um fixo, o administrador não dá dono, e um nome que a empresa não tem, ROLE_NOT_FOUND', async (t) => {
  const w = await world(t)
  await createRole(w, w.ana, ATENDENTE)
  async function change(actor: Person, target: Person, role: string) {
    return libraryCall(w.hub, actor, {
      method: 'POST',
      url: UPDATE_MEMBER_ROLE,
      body: {
        memberId: await memberIdOf(w.hub, w.companyId, target.id),
        role,
        organizationId: w.companyId,
      },
    })
  }
  const given = await change(w.ana, w.bruno, 'atendente')
  assert.equal(given.statusCode, 200, given.body)
  assert.equal(Object(given.json()).role, 'atendente')
  assert.equal((await change(w.admin, w.developer, 'atendente')).statusCode, 200)
  assert.equal((await change(w.admin, w.developer, 'developer')).statusCode, 200)

  const below = await change(w.bruno, w.developer, 'admin')
  assert.deepEqual(
    [below.statusCode, codeOf(below)],
    [403, 'YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER'],
  )
  const unknown = await change(w.ana, w.admin, 'fantasma')
  assert.equal(unknown.statusCode, 400)
  assert.equal(codeOf(unknown), 'ROLE_NOT_FOUND')
  const rows = await w.hub.test.asOwner(
    `select count(*)::int as n from auth.member where company_id = $1 and role = 'atendente'`,
    [w.companyId],
  )
  assert.deepEqual(rows, [{ n: 1 }])
})

test('convite com papel próprio: o administrador convida como Atendente, o e-mail diz o rótulo, quem aceita entra com ele; um nome que a empresa não tem, 400', async (t) => {
  const w = await world(t)
  await createRole(w, w.ana, ATENDENTE)
  const organizationId = w.companyId

  const unknown = await inviteMember(w.hub, w.admin, {
    email: INVITEE,
    role: 'fantasma',
    organizationId,
  })
  assert.equal(unknown.statusCode, 400)
  assert.match(String(Object(unknown.json()).message), /fantasma/)
  const refused = await inviteMember(w.hub, w.bruno, {
    email: INVITEE,
    role: 'atendente',
    organizationId,
  })
  assert.deepEqual(
    [refused.statusCode, codeOf(refused)],
    [403, 'YOU_ARE_NOT_ALLOWED_TO_INVITE_USERS_TO_THIS_ORGANIZATION'],
  )
  assert.equal(w.hub.mail.sent.length, 0)

  const response = await inviteMember(w.hub, w.admin, {
    email: INVITEE,
    role: 'atendente',
    organizationId,
  })
  assert.equal(response.statusCode, 200, response.body)
  const invitation = Object(response.json())
  assert.equal(invitation.role, 'atendente')
  const [sent] = await mailed(w.hub)
  assert.ok(sent?.text.includes('Atendente'), sent?.text)

  const davi = await personOn(w.hub, { name: 'Davi Costa', email: INVITEE })
  const accepted = await acceptInvitation(w.hub, davi, invitation.id)
  assert.equal(accepted.statusCode, 200)
  assert.deepEqual(
    await w.hub.test.asOwner('select role from auth.member where user_id = $1', [davi.id]),
    [{ role: 'atendente' }],
  )
})

test('o papel de outra empresa não vale aqui: trocar, convidar, mudar e apagar dão ROLE_NOT_FOUND ou recusa, e o papel de lá fica', async (t) => {
  const w = await world(t)
  const eva = await personOn(w.hub, { name: 'Eva Prado', email: 'eva@example.test' })
  const other = await plantCompany(w.hub.test, eva.id)
  const made = await libraryCall(w.hub, eva, {
    method: 'POST',
    url: '/api/auth/organization/create-role',
    body: {
      organizationId: other,
      role: 'Contador',
      permission: {},
      additionalFields: { label: 'Contador' },
    },
  })
  assert.equal(made.statusCode, 200, made.body)

  const swapped = await libraryCall(w.hub, w.ana, {
    method: 'POST',
    url: UPDATE_MEMBER_ROLE,
    body: {
      memberId: await memberIdOf(w.hub, w.companyId, w.bruno.id),
      role: 'contador',
      organizationId: w.companyId,
    },
  })
  const invited = await inviteMember(w.hub, w.ana, {
    email: INVITEE,
    role: 'contador',
    organizationId: w.companyId,
  })
  const changed = await updateRole(w, w.ana, 'contador', {})
  const deleted = await deleteRole(w, w.ana, 'contador')
  assert.equal(invited.statusCode, 400)
  assert.match(String(Object(invited.json()).message), /contador/)
  for (const response of [swapped, changed, deleted])
    assert.deepEqual([response.statusCode, codeOf(response)], [400, 'ROLE_NOT_FOUND'])
  assert.equal(
    (await roles(w)).some((one) => one.role === 'contador'),
    false,
  )
  const rows = await w.hub.test.asOwner(
    `select role from auth.organization_role where company_id = $1 and role = 'contador'`,
    [other],
  )
  assert.equal(rows.length, 1)
})

test('um papel só por pessoa: lista de papéis em update-member-role e em invite-member é recusada, e o papel do membro segue um só', async (t) => {
  const w = await world(t)
  await createRole(w, w.ana, ATENDENTE)
  const memberId = await memberIdOf(w.hub, w.companyId, w.bruno.id)
  const change = await libraryCall(w.hub, w.admin, {
    method: 'POST',
    url: UPDATE_MEMBER_ROLE,
    body: { memberId, role: 'member,developer', organizationId: w.companyId },
  })
  assert.deepEqual([change.statusCode, codeOf(change)], [400, 'ROLE_LIST_REFUSED'])
  const listed = await libraryCall(w.hub, w.admin, {
    method: 'POST',
    url: UPDATE_MEMBER_ROLE,
    body: { memberId, role: ['member', 'atendente'], organizationId: w.companyId },
  })
  assert.deepEqual([listed.statusCode, codeOf(listed)], [400, 'ROLE_LIST_REFUSED'])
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
  assert.deepEqual(
    await w.hub.test.asOwner(`select count(*)::int as n from auth.invitation where email = $1`, [
      INVITEE,
    ]),
    [{ n: 0 }],
  )
  assert.equal(w.hub.mail.sent.length, 0)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Member } from '@conexus/contracts'
import { id, post } from '../../testing/test-hub.ts'
import { codeOf } from './test-library.ts'
import { act, change, remove, rolesOf, world } from './test-members.ts'

test('Central: sem virar membro, lista pessoas e convites de empresa ativa, muda papéis, tira e convida dono; outro, 404', async (t) => {
  const w = await world(t)
  const { hub, base } = w
  const { davi, edu, central } = w.people
  const listed = await act(hub, central, 'GET', `${base}/members`)
  assert.equal(listed.statusCode, 200)
  const { members } = Object(listed.json())
  assert.deepEqual(
    members.map((one: Member) => [one.email.split('@')[0], one.mayRemove, one.mayChangeTo]),
    [
      ['ana', true, ['admin', 'developer', 'member']],
      ['bruno', true, ['owner', 'developer', 'member']],
      ['carla', true, ['owner', 'developer', 'member']],
      ['davi', true, ['owner', 'admin', 'developer']],
      ['edu', true, ['owner', 'admin', 'developer']],
      ['gil', true, ['admin', 'developer', 'member']],
    ],
  )
  assert.equal((await act(hub, central, 'GET', `${base}/invitations`)).statusCode, 200)
  assert.equal((await change(w, central, davi, 'admin', 'member')).statusCode, 200)
  const project = id()
  await hub.test.asOwner(
    `insert into projects.project (id, company_id, name, attempt_key, created_at, host_label)
      values ($2, $1, 'Pedidos', 'k1', now(), 'pedidos--empresa')`,
    [w.companyId, project],
  )
  await hub.test.asOwner(
    'insert into apps.app (project_id, company_id, published_by) values ($1, $2, $3)',
    [project, w.companyId, edu.id],
  )
  assert.equal((await remove(w, central, edu)).statusCode, 204)
  assert.deepEqual(
    await hub.test.asOwner(
      `select subject_person_id, detail from audit.admin_entry where kind = 'APP_PUBLISHER_LEFT'`,
    ),
    [{ subject_person_id: edu.id, detail: { projectIds: [project] } }],
    'who published leaves by the Central too',
  )
  assert.deepEqual(await rolesOf(w), {
    ana: 'owner',
    bruno: 'admin',
    carla: 'admin',
    davi: 'admin',
    gil: 'owner',
  })
  assert.equal((await act(hub, central, 'GET', base)).statusCode, 404)
  assert.deepEqual(
    await hub.test.asOwner('select 1 from auth.member where user_id = $1', [central.id]),
    [],
  )
})

test('Central: o único dono não sai nem perde o papel', async (t) => {
  const w = await world(t)
  const { ana, central } = w.people
  await w.seat({ ana: 'owner', davi: 'member' })
  const removed = await remove(w, central, ana)
  const demoted = await change(w, central, ana, 'admin', 'owner')
  assert.deepEqual([removed.statusCode, demoted.statusCode], [409, 409])
  assert.deepEqual([codeOf(removed), codeOf(demoted)], ['LAST_OWNER', 'LAST_OWNER'])
  assert.deepEqual(await rolesOf(w), { ana: 'owner', davi: 'member' })
})

test('tirar pelo Hub é só da Central, e trocar o papel pede a permissão: o dono não tira, o membro não troca, e a pessoa fica', async (t) => {
  const w = await world(t)
  const { ana, davi, edu } = w.people
  const before = await rolesOf(w)
  for (const answer of [
    await remove(w, ana, davi),
    await change(w, edu, davi, 'admin', 'member'),
  ]) {
    assert.deepEqual([answer.statusCode, codeOf(answer)], [404, 'NOT_FOUND'])
  }
  assert.deepEqual(await rolesOf(w), before)
})

test('a porta da Central recusa um membro antes do operador: o operador plantado como membro recebe 404 e ninguém muda', async (t) => {
  const w = await world(t)
  const { central, davi } = w.people
  await w.hub.test.asOwner(
    `insert into auth.member (id, company_id, user_id, role, created_at) values ($1, $2, $3, 'member', now())`,
    [id(), w.companyId, central.id],
  )
  const before = await rolesOf(w)
  for (const answer of [
    await remove(w, central, davi),
    await change(w, central, davi, 'admin', 'member'),
  ]) {
    assert.deepEqual([answer.statusCode, codeOf(answer)], [404, 'NOT_FOUND'])
  }
  assert.deepEqual(await rolesOf(w), before)
})

test('Central: convida dono como Conexus, um de cada vez e só dono; quem não é da empresa nem operador, 404', async (t) => {
  const w = await world(t)
  const { hub, base } = w
  const { ana, fabi, central } = w.people
  const owner = { email: 'hugo@example.test', role: 'owner' }
  const invited = await post(hub, central, `${base}/invitations`, owner)
  assert.equal(invited.statusCode, 201)
  const [mail] = hub.mail.sent
  assert.equal(mail?.subject, 'Convite para Empresa Teste')
  assert.ok(mail?.text.includes('Conexus convidou você para entrar em Empresa Teste'))
  const second = await post(hub, central, `${base}/invitations`, {
    ...owner,
    email: 'ines@example.test',
  })
  assert.deepEqual([second.statusCode, codeOf(second)], [409, 'OWNER_INVITATION_OPEN'])
  const asAdmin = await post(hub, central, `${base}/invitations`, { ...owner, role: 'admin' })
  assert.deepEqual([asAdmin.statusCode, codeOf(asAdmin)], [403, 'INVITATION_ROLE_REFUSED'])
  // Anyone else who is not of the company gets the same not-found.
  for (const response of [
    await act(hub, fabi, 'GET', `${base}/members`),
    await act(hub, fabi, 'GET', `${base}/invitations`),
    await remove(w, fabi, ana),
    await change(w, fabi, ana, 'member', 'owner'),
    await post(hub, fabi, `${base}/invitations`, owner),
  ]) {
    assert.deepEqual([response.statusCode, codeOf(response)], [404, 'NOT_FOUND'])
  }
})

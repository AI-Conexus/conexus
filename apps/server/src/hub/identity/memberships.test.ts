import assert from 'node:assert/strict'
import { test } from 'node:test'
import { answering } from '../apps/test-answering.ts'
import type { Hub, Person } from './test-hub.ts'
import { call, id } from './test-hub.ts'
import {
  codeOf,
  LEAVE,
  LIST_MEMBERS,
  libraryCall,
  memberIdOf,
  REMOVE_MEMBER,
  removeMemberOf,
  UPDATE_MEMBER_ROLE,
} from './test-library.ts'
import type { World } from './test-members.ts'
import { FULL, rolesOf, world } from './test-members.ts'

const ONLY_OWNER = 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER'
const NO_OWNER = 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_WITHOUT_AN_OWNER'
const PROJECT = 'p'.repeat(32)
const NOT_ALLOWED_TO_UPDATE = 'YOU_ARE_NOT_ALLOWED_TO_UPDATE_THIS_MEMBER'

async function remove(w: World, actor: Person, target: Person) {
  const memberIdOrEmail = await memberIdOf(w.hub, w.companyId, target.id)
  return libraryCall(w.hub, actor, {
    method: 'POST',
    url: REMOVE_MEMBER,
    body: { memberIdOrEmail, organizationId: w.companyId },
  })
}

async function change(w: World, actor: Person, target: Person, role: string) {
  const memberId = await memberIdOf(w.hub, w.companyId, target.id)
  return libraryCall(w.hub, actor, {
    method: 'POST',
    url: UPDATE_MEMBER_ROLE,
    body: { memberId, role, organizationId: w.companyId },
  })
}

function leave(hub: Hub, companyId: string, person: Person) {
  return libraryCall(hub, person, {
    method: 'POST',
    url: LEAVE,
    body: { organizationId: companyId },
  })
}

test('quem tira quem: o dono tira qualquer um, o administrador só administrador e membro, o membro ninguém; quem não é da empresa, 400', async (t) => {
  const w = await world(t)
  const { ana, gil, bruno, carla, davi, edu, fabi } = w.people
  const cases: [Person, Person, number, string?][] = [
    [ana, gil, 200],
    [ana, bruno, 200],
    [ana, davi, 200],
    [gil, ana, 200],
    [bruno, carla, 200],
    [bruno, davi, 200],
    [bruno, ana, 400, ONLY_OWNER],
    [bruno, gil, 400, ONLY_OWNER],
    [davi, edu, 401, 'YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER'],
    [davi, ana, 400, ONLY_OWNER],
    [davi, davi, 401, 'YOU_ARE_NOT_ALLOWED_TO_DELETE_THIS_MEMBER'],
    [bruno, bruno, 200],
    [ana, ana, 200],
    [fabi, davi, 400, 'MEMBER_NOT_FOUND'],
  ]
  for (const [actor, target, status, code] of cases) {
    await w.seat()
    const response = await remove(w, actor, target)
    assert.equal(response.statusCode, status, `${actor.id} → ${target.id}: ${response.body}`)
    if (code !== undefined) assert.equal(codeOf(response), code)
  }
  await w.seat()
  assert.equal((await remove(w, ana, davi)).statusCode, 200)
  // A person who was taken out loses the company at the next request, with no sign-out.
  assert.equal((await call(w.hub, davi, 'GET', w.base)).statusCode, 404)
  const listed = await libraryCall(w.hub, davi, {
    method: 'GET',
    url: `${LIST_MEMBERS}?organizationId=${w.companyId}`,
  })
  assert.deepEqual(
    [listed.statusCode, codeOf(listed)],
    [403, 'YOU_ARE_NOT_A_MEMBER_OF_THIS_ORGANIZATION'],
  )
  assert.deepEqual(await rolesOf(w), {
    ana: 'owner',
    bruno: 'admin',
    carla: 'admin',
    edu: 'member',
    gil: 'owner',
  })
  const unknown = await libraryCall(w.hub, ana, {
    method: 'POST',
    url: REMOVE_MEMBER,
    body: { memberIdOrEmail: id(), organizationId: w.companyId },
  })
  assert.deepEqual([unknown.statusCode, codeOf(unknown)], [400, 'MEMBER_NOT_FOUND'])
  assert.deepEqual(await rolesOf(w), {
    ana: 'owner',
    bruno: 'admin',
    carla: 'admin',
    edu: 'member',
    gil: 'owner',
  })
  void edu
  void FULL
})

type Cell = [
  label: string,
  actor: 'ana' | 'gil' | 'bruno' | 'davi' | 'fabi',
  target: 'ana' | 'gil' | 'bruno' | 'carla' | 'davi' | 'edu',
  role: string,
  status: number,
  code: string | undefined,
  changed: Record<string, string>,
]
const CELLS: Cell[] = [
  ['dono rebaixa outro dono', 'ana', 'gil', 'admin', 200, undefined, { gil: 'admin' }],
  ['dono torna dono um membro', 'ana', 'davi', 'owner', 200, undefined, { davi: 'owner' }],
  ['dono muda administrador', 'ana', 'bruno', 'member', 200, undefined, { bruno: 'member' }],
  [
    'dono rebaixa a si, havendo outro dono',
    'gil',
    'gil',
    'member',
    200,
    undefined,
    { gil: 'member' },
  ],
  [
    'administrador entre administrador e membro',
    'bruno',
    'carla',
    'member',
    200,
    undefined,
    { carla: 'member' },
  ],
  [
    'administrador torna administrador um membro',
    'bruno',
    'davi',
    'admin',
    200,
    undefined,
    { davi: 'admin' },
  ],
  ['administrador a si', 'bruno', 'bruno', 'member', 200, undefined, { bruno: 'member' }],
  ['administrador não muda dono', 'bruno', 'ana', 'admin', 403, NOT_ALLOWED_TO_UPDATE, {}],
  ['administrador não dá dono', 'bruno', 'davi', 'owner', 403, NOT_ALLOWED_TO_UPDATE, {}],
  ['membro não muda ninguém', 'davi', 'edu', 'admin', 403, NOT_ALLOWED_TO_UPDATE, {}],
  ['de fora', 'fabi', 'davi', 'admin', 400, 'MEMBER_NOT_FOUND', {}],
  ['o mesmo papel não muda nada', 'ana', 'davi', 'member', 200, undefined, {}],
]

test('papel: cada célula de quem muda o papel de quem, com a recusa da biblioteca', async (t) => {
  const w = await world(t)
  for (const [label, actor, target, role, status, code, changed] of CELLS) {
    await w.seat()
    const response = await change(w, w.people[actor], w.people[target], role)
    assert.equal(response.statusCode, status, `${label}: ${response.body}`)
    if (code !== undefined) assert.equal(codeOf(response), code, label)
    assert.deepEqual(await rolesOf(w), { ...rolesAt(FULL), ...changed }, label)
  }
  const answered = await change(w, w.people.bruno, w.people.davi, 'admin')
  assert.equal(answered.statusCode, 200)
  assert.deepEqual(
    [Object(answered.json()).role, Object(answered.json()).userId],
    ['admin', w.people.davi.id],
  )
})

function rolesAt(roster: typeof FULL): Record<string, string> {
  return Object.fromEntries(Object.entries(roster).map(([name, role]) => [name, String(role)]))
}

test('último dono: sair, ser tirado ou se rebaixar, um pedido de cada vez, recebe a recusa da biblioteca, e a empresa e o que ele enviou ficam', async (t) => {
  const w = await world(t)
  const { ana, davi } = w.people
  await w.seat({ ana: 'owner', davi: 'member' })
  await w.hub.test.asOwner(
    `insert into auth.invitation (id, company_id, email, role, status, expires_at, created_at, inviter_id)
      values ($1, $2, 'erin@example.test', 'member', 'pending', now() + interval '1 day', now(), $3)`,
    [id(), w.companyId, ana.id],
  )
  const left = await leave(w.hub, w.companyId, ana)
  assert.deepEqual([left.statusCode, codeOf(left)], [400, ONLY_OWNER])
  const removed = await remove(w, ana, ana)
  assert.deepEqual([removed.statusCode, codeOf(removed)], [400, ONLY_OWNER])
  const demoted = await change(w, ana, ana, 'member')
  assert.deepEqual([demoted.statusCode, codeOf(demoted)], [400, NO_OWNER])
  assert.deepEqual(await rolesOf(w), { ana: 'owner', davi: 'member' })
  const sent = await w.hub.test.asOwner(
    'select status from auth.invitation where inviter_id = $1',
    [ana.id],
  )
  assert.deepEqual(sent, [{ status: 'pending' }])
  assert.equal((await change(w, ana, davi, 'owner')).statusCode, 200)
  assert.equal((await leave(w.hub, w.companyId, ana)).statusCode, 200)
  assert.deepEqual(await rolesOf(w), { davi: 'owner' })
})

test('sair: o membro sai pelo leave nativo, perde a empresa na hora, e o que enviou e o app que tinha antes de entrar saem com ele', async (t) => {
  const w = await world(t)
  const { davi, ana } = w.people
  await w.hub.test.asOwner(
    `insert into projects.project (id, company_id, name, attempt_key, created_at, host_label)
      values ($2, $1, 'Pedidos', 'k1', now(), 'pedidos--empresa')`,
    [w.companyId, PROJECT],
  )
  await w.hub.test.asOwner(
    `insert into projects.app_access (company_id, project_id, person_id) values ($1, $3, $2)`,
    [w.companyId, davi.id, PROJECT],
  )
  await w.hub.test.asOwner(
    `insert into auth.invitation (id, company_id, email, role, status, expires_at, created_at, inviter_id)
      values ($1, $2, 'erin@example.test', 'member', 'pending', now() + interval '1 day', now(), $3)`,
    [id(), w.companyId, davi.id],
  )
  const left = await leave(w.hub, w.companyId, davi)
  assert.equal(left.statusCode, 200, left.body)
  assert.equal((await call(w.hub, davi, 'GET', w.base)).statusCode, 404)
  assert.deepEqual(
    await w.hub.test.asOwner(
      'select count(*)::int as n from projects.app_access where person_id = $1',
      [davi.id],
    ),
    [{ n: 0 }],
  )
  assert.deepEqual(
    await w.hub.test.asOwner('select status from auth.invitation where inviter_id = $1', [davi.id]),
    [{ status: 'canceled' }],
  )
  const again = await leave(w.hub, w.companyId, davi)
  assert.deepEqual([again.statusCode, codeOf(again)], [400, 'MEMBER_NOT_FOUND'])
  void ana
})

test('tirar: quem é tirado perde o que enviou e o app de antes de entrar; uma recusa da biblioteca não toca em nada', async (t) => {
  const w = await world(t)
  const { ana, bruno, davi } = w.people
  await w.hub.test.asOwner(
    `insert into projects.project (id, company_id, name, attempt_key, created_at, host_label)
      values ($2, $1, 'Pedidos', 'k1', now(), 'pedidos--empresa')`,
    [w.companyId, PROJECT],
  )
  await w.hub.test.asOwner(
    `insert into projects.app_access (company_id, project_id, person_id) values ($1, $3, $2)`,
    [w.companyId, davi.id, PROJECT],
  )
  await w.hub.test.asOwner(
    `insert into auth.invitation (id, company_id, email, role, status, expires_at, created_at, inviter_id)
      values ($1, $2, 'erin@example.test', 'member', 'pending', now() + interval '1 day', now(), $3)`,
    [id(), w.companyId, davi.id],
  )
  const refused = await remove(w, bruno, ana)
  assert.equal(refused.statusCode, 400)
  const denied = await remove(w, davi, bruno)
  assert.equal(denied.statusCode, 401)
  const kept = 'select count(*)::int as n from projects.app_access where person_id = $1'
  assert.deepEqual(await w.hub.test.asOwner(kept, [davi.id]), [{ n: 1 }])
  assert.equal((await remove(w, ana, davi)).statusCode, 200)
  assert.deepEqual(await w.hub.test.asOwner(kept, [davi.id]), [{ n: 0 }])
  assert.deepEqual(
    await w.hub.test.asOwner('select status from auth.invitation where inviter_id = $1', [davi.id]),
    [{ status: 'canceled' }],
  )
})

test('tirar: se o gancho que solta o acesso falha, a pessoa fica na empresa e com o que tinha (a ordem fecha)', async (t) => {
  const w = await world(t)
  const { ana, davi } = w.people
  await w.hub.test.asOwner(`create function refuse() returns trigger language plpgsql as
    $$ begin raise exception 'planted'; end $$`)
  await w.hub.test.asOwner(
    `insert into auth.invitation (id, company_id, email, role, status, expires_at, created_at, inviter_id)
      values ($1, $2, 'erin@example.test', 'member', 'pending', now() + interval '1 day', now(), $3)`,
    [id(), w.companyId, davi.id],
  )
  await w.hub.test.asOwner(`create trigger refuse before update on auth.invitation
    for each row execute function refuse()`)
  const refused = await remove(w, ana, davi)
  assert.ok(refused.statusCode >= 500, String(refused.statusCode))
  assert.equal(Object(await rolesOf(w)).davi, 'member')
  const mine = await leave(w.hub, w.companyId, davi)
  assert.ok(mine.statusCode >= 500, String(mine.statusCode))
  assert.equal(Object(await rolesOf(w)).davi, 'member')
  await w.hub.test.asOwner('drop trigger refuse on auth.invitation')
  assert.equal((await remove(w, ana, davi)).statusCode, 200)
})

test('quem publicou sai, o app continua: a saída grava os Projetos da pessoa', async (t) => {
  const on = await answering(t)
  const { ana, dora } = on
  await on.grants.set(ana, { kind: 'PERSON', personId: dora.id }, on.connectionId, {
    kind: 'READ',
  })
  const project = `/api/companies/${on.companyId}/projects/${on.projectId}`
  assert.equal((await call(on.hub, ana, 'PUT', `${project}/people/${dora.id}`)).statusCode, 204)
  const published = `${project}/published-version`
  const hers = await call(on.hub, dora, 'PUT', published, { number: 1 })
  assert.equal(hers.statusCode, 200, hers.body)
  assert.equal(await on.carlaReads(), 'OK')
  const removed = await removeMemberOf(on.hub, ana, on.companyId, dora.id)
  assert.equal(removed.statusCode, 200, removed.body)
  assert.deepEqual(await on.lines('APP_PUBLISHER_LEFT'), [
    { actor_id: ana.id, subject_person_id: dora.id, detail: { projectIds: [on.projectId] } },
  ])
  assert.equal(await on.carlaReads(), 'OK')
  const leaving = await removeMemberOf(on.hub, ana, on.companyId, on.carla.id)
  assert.equal(leaving.statusCode, 200, leaving.body)
  assert.equal((await on.lines('APP_PUBLISHER_LEFT')).length, 1, 'who answers for nothing, no line')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appCalls } from '../connectors/test-app-calls.ts'
import { ANA_OWNER, BRUNO, CARLA, call, hubOn, personOn, post } from '../identity/test-hub.ts'
import {
  acceptInvitation,
  CANCEL_INVITATION,
  changeRoleOf,
  codeOf,
  inviteMember,
  LEAVE,
  libraryCall,
  memberOn,
  plantCompany,
  removeMemberOf,
} from '../identity/test-library.ts'
import { act, change, remove, world } from '../identity/test-members.ts'
import { groupsOf } from '../identity/test-teams.ts'
import { appCompany } from '../projects/test-app-company.ts'
import { pedidos } from '../requests/test-requests.ts'
import { newSince, recorded } from './test-admin-entries.ts'

const DAVI = { name: 'Davi Costa', email: 'davi@example.test' }
const IARA = { name: 'Iara Luz', email: 'iara@example.test' }

async function company(t: Parameters<typeof hubOn>[0]) {
  const hub = await hubOn(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const carla = await memberOn(hub, companyId, CARLA, 'member')
  const davi = await memberOn(hub, companyId, DAVI, 'member')
  return { hub, ana, bruno, carla, davi, companyId }
}

function by(person: { id: string }, name: string | null, kind = 'MEMBER') {
  return { personId: person.id, name, kind }
}

test('a mudança de papel pela rota da biblioteca deixa a linha com quem agiu', async (t) => {
  const c = await company(t)
  const changed = await changeRoleOf(c.hub, c.bruno, c.companyId, c.davi.id, 'developer')
  assert.equal(changed.statusCode, 200, changed.body)
  assert.deepEqual(await recorded(c.hub, c.ana, c.companyId), [
    {
      actor: by(c.bruno, 'Bruno Reis'),
      subject: { personId: c.davi.id, name: 'Davi Costa' },
      entry: { kind: 'MEMBER_ROLE_CHANGED', subjectPersonId: c.davi.id, role: 'developer' },
    },
  ])
  assert.deepEqual(await c.hub.test.asOwner('select detail from audit.admin_entry'), [
    { detail: { role: 'developer' } },
  ])
  // A refused call is no act.
  const refused = await changeRoleOf(c.hub, c.carla, c.companyId, c.davi.id, 'admin')
  assert.equal(refused.statusCode, 403, refused.body)
  assert.equal((await recorded(c.hub, c.ana, c.companyId)).length, 1)
})

test('remover, sair, convidar, reenviar, cancelar e aceitar deixam uma linha cada', async (t) => {
  const c = await company(t)
  const { hub, ana, bruno, carla, davi, companyId } = c
  assert.equal((await removeMemberOf(hub, ana, companyId, davi.id)).statusCode, 200)
  const left = await libraryCall(hub, carla, {
    method: 'POST',
    url: LEAVE,
    body: { organizationId: companyId },
  })
  assert.equal(left.statusCode, 200, left.body)
  const body = { email: IARA.email, role: 'member', organizationId: companyId }
  const first = String(Object((await inviteMember(hub, bruno, body)).json()).id)
  const again = await inviteMember(hub, bruno, { ...body, resend: true })
  assert.equal(Object(again.json()).id, first, again.body)
  const canceled = await libraryCall(hub, ana, {
    method: 'POST',
    url: CANCEL_INVITATION,
    body: { invitationId: first },
  })
  assert.equal(canceled.statusCode, 200, canceled.body)
  const second = String(Object((await inviteMember(hub, ana, body)).json()).id)
  const invitee = await personOn(hub, IARA)
  assert.equal((await acceptInvitation(hub, invitee, second)).statusCode, 200)

  const lines = await recorded(hub, ana, companyId)
  function invited(invitationId: string, kind: string) {
    return { kind, invitationId, role: 'member' }
  }
  assert.deepEqual(
    lines.map((one) => [one.actor, one.subject, one.entry]),
    [
      [
        by(ana, 'Ana Lima'),
        { personId: davi.id, name: null },
        { kind: 'MEMBER_REMOVED', subjectPersonId: davi.id },
      ],
      [
        by(carla, null, 'SELF'),
        { personId: carla.id, name: null },
        { kind: 'MEMBER_LEFT', subjectPersonId: carla.id },
      ],
      [by(bruno, 'Bruno Reis'), null, invited(first, 'INVITATION_CREATED')],
      [by(bruno, 'Bruno Reis'), null, invited(first, 'INVITATION_RENEWED')],
      [by(ana, 'Ana Lima'), null, { kind: 'INVITATION_CANCELED', invitationId: first }],
      [by(ana, 'Ana Lima'), null, invited(second, 'INVITATION_CREATED')],
      [
        by(invitee, 'Iara Luz', 'SELF'),
        null,
        { kind: 'INVITATION_ACCEPTED', invitationId: second },
      ],
    ],
  )
})

test('a Central age e a linha diz operador', async (t) => {
  const w = await world(t)
  const { hub, base, companyId } = w
  const { ana, davi, edu, central } = w.people
  assert.equal((await change(w, central, davi, 'admin', 'member')).statusCode, 200)
  assert.equal((await remove(w, central, edu)).statusCode, 204)
  const owner = { email: 'hugo@example.test', role: 'owner' }
  const invited = await post(hub, central, `${base}/invitations`, owner)
  assert.equal(invited.statusCode, 201, invited.body)
  const [row] = await hub.test.asOwner('select id from auth.invitation where email = $1', [
    owner.email,
  ])
  const invitationId = String(Object(row).id)
  const at = `${base}/invitations/${invitationId}`
  const renewed = await act(hub, central, 'PUT', at, { revision: 0 })
  assert.equal(renewed.statusCode, 200, renewed.body)
  const { revision } = Object(renewed.json()).invitation
  const canceled = await act(hub, central, 'DELETE', at, { revision })
  assert.equal(canceled.statusCode, 204, canceled.body)

  const lines = await recorded(hub, ana, companyId)
  for (const line of lines) assert.deepEqual(line.actor, by(central, null, 'OPERATOR'))
  assert.deepEqual(
    lines.map((one) => one.entry),
    [
      { kind: 'MEMBER_ROLE_CHANGED', subjectPersonId: davi.id, role: 'admin' },
      { kind: 'MEMBER_REMOVED', subjectPersonId: edu.id },
      { kind: 'INVITATION_CREATED', invitationId, role: 'owner' },
      { kind: 'INVITATION_RENEWED', invitationId, role: 'owner' },
      { kind: 'INVITATION_CANCELED', invitationId },
    ],
  )
})

test('decidir pedido e publicar deixam a linha; o ato recusado no meio não deixa linha', async (t) => {
  const on = await pedidos(t, 3)
  const { hub, ana, bruno, companyId, projectId } = on
  assert.equal((await on.publish(ana, 1)).statusCode, 200)
  const two = await on.asked(bruno, 2)
  const [published] = await newSince(hub, ana, companyId, 0)
  assert.deepEqual(published?.actor, by(ana, 'Ana Lima'))
  assert.equal(published?.entry.kind, 'APP_VERSION_PUBLISHED')
  assert.equal(published?.entry.projectId, projectId)

  assert.equal((await on.decide(ana, two, { decision: 'APPROVE' })).statusCode, 200)
  const approved = await newSince(hub, ana, companyId, 1)
  assert.deepEqual(
    approved.map((one) => one.entry.kind),
    ['APP_VERSION_PUBLISHED', 'PUBLISH_REQUEST_DECIDED'],
  )
  assert.deepEqual(approved[1]?.entry, {
    kind: 'PUBLISH_REQUEST_DECIDED',
    subjectPersonId: bruno.id,
    projectId,
    number: 2,
    decision: 'APPROVED',
  })

  const three = await on.asked(bruno, 3)
  await hub.test.asOwner(
    `update apps.app_version set manifest = jsonb_set(manifest, '{connectors}',
       '[{"connector":"sankhya","operations":["empresas"]}]') where number = 3`,
  )
  // The decision's line is written before the publication refuses, in the same transaction.
  const refused = await on.decide(ana, three, { decision: 'APPROVE' })
  assert.equal(codeOf(refused), 'CONNECTOR_NOT_GRANTED', refused.body)
  assert.equal((await recorded(hub, ana, companyId)).length, 3)

  assert.equal((await on.decide(ana, three, { decision: 'DECLINE' })).statusCode, 200)
  const [declined] = await newSince(hub, ana, companyId, 3)
  assert.equal(declined?.entry.decision, 'DECLINED')
  // Publishing the version that is live changes nothing, so it is no line.
  assert.equal((await on.publish(ana, 2)).statusCode, 200)
  assert.equal((await recorded(hub, ana, companyId)).length, 4)
})

test('ligar, liberar, tirar a liberação e remover a conexão deixam uma linha cada', async (t) => {
  const on = await appCalls(t)
  const { hub, ana, companyId, projectId, routes } = on
  const connectionId = await on.connect('Matriz', false)
  for (const method of ['PUT', 'PUT', 'DELETE', 'DELETE'] as const) {
    assert.ok((await call(hub, ana, method, routes.grant(connectionId))).statusCode < 300)
  }
  const removed = await call(hub, ana, 'DELETE', `${routes.connections}/${connectionId}`)
  assert.equal(removed.statusCode, 200, removed.body)
  await call(hub, ana, 'DELETE', `${routes.connections}/${connectionId}`)

  const lines = await recorded(hub, ana, companyId)
  const connection = { connectionId, connector: 'sankhya' }
  assert.deepEqual(
    lines.map((one) => [one.actor, one.entry]),
    [
      { kind: 'CONNECTION_LINKED', ...connection },
      { kind: 'PROJECT_CONNECTION_GRANTED', projectId, connectionId },
      { kind: 'PROJECT_CONNECTION_REVOKED', projectId, connectionId },
      { kind: 'CONNECTION_REMOVED', ...connection },
    ].map((entry) => [by(ana, 'Ana Lima'), entry]),
  )
})

test('mudar e tirar o acesso a um app deixam a linha com a pessoa', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, companyId, projectId, access } = c
  const carla = await personOn(hub, CARLA)
  await c.admit(carla, CARLA.email, 'vendedor')
  const before = (await recorded(hub, ana, companyId)).length
  const changed = await call(hub, ana, 'PUT', `${access}/${carla.id}`, { role: 'gerente' })
  assert.equal(changed.statusCode, 200, changed.body)
  const unknown = await call(hub, ana, 'PUT', `${access}/${carla.id}`, { role: 'diretor' })
  assert.equal(codeOf(unknown), 'APP_ROLE_UNKNOWN', unknown.body)
  const revoked = await call(hub, ana, 'DELETE', `${access}/${carla.id}`)
  assert.equal(revoked.statusCode, 204, revoked.body)
  const lines = (await recorded(hub, ana, companyId)).slice(before)
  assert.deepEqual(
    lines.map((one) => one.entry),
    [
      { kind: 'APP_ACCESS_CHANGED', subjectPersonId: carla.id, projectId, access: 'gerente' },
      { kind: 'APP_ACCESS_REVOKED', subjectPersonId: carla.id, projectId },
    ],
  )
})

test('o ato sem a empresa no pedido entra no registro da empresa ativa da sessão', async (t) => {
  const c = await company(t)
  const teamId = await groupsOf(c.hub, c.companyId).made(c.ana, 'Vendas')
  // Accepting an invitation is what leaves a session with an active company.
  const body = { email: IARA.email, role: 'admin', organizationId: c.companyId }
  const invitationId = String(Object((await inviteMember(c.hub, c.ana, body)).json()).id)
  const iara = await personOn(c.hub, IARA)
  assert.equal((await acceptInvitation(c.hub, iara, invitationId)).statusCode, 200)
  const removed = await libraryCall(c.hub, iara, {
    method: 'POST',
    url: '/api/auth/organization/remove-team',
    body: { teamId },
  })
  assert.equal(removed.statusCode, 200, removed.body)
  const last = (await recorded(c.hub, c.ana, c.companyId)).at(-1)
  assert.deepEqual(
    [last?.actor, last?.entry],
    [by(iara, 'Iara Luz'), { kind: 'TEAM_REMOVED', teamId }],
  )
})

test('os atos de grupo', async (t) => {
  const c = await company(t)
  const { hub, ana, bruno, davi, companyId } = c
  const groups = groupsOf(hub, companyId)
  const teamId = await groups.made(bruno, 'Vendas')
  for (const answer of [
    await groups.rename(bruno, teamId, 'Comercial'),
    await groups.add(bruno, teamId, davi.id),
    await groups.take(ana, teamId, davi.id),
  ]) {
    assert.equal(answer.statusCode, 200, answer.body)
  }
  const invited = await inviteMember(hub, ana, {
    ...{ email: IARA.email, role: 'member', organizationId: companyId, teamId },
  })
  const invitationId = String(Object(invited.json()).id)
  assert.equal((await groups.remove(ana, teamId)).statusCode, 200)
  // A refused write is no act.
  assert.equal((await groups.create(davi, 'Minha')).statusCode, 403)

  const person = { subjectPersonId: davi.id, teamId }
  assert.deepEqual(
    (await recorded(hub, ana, companyId)).map((one) => [one.actor, one.entry]),
    [
      [by(bruno, 'Bruno Reis'), { kind: 'TEAM_CREATED', teamId, name: 'Vendas' }],
      [by(bruno, 'Bruno Reis'), { kind: 'TEAM_RENAMED', teamId, name: 'Comercial' }],
      [by(bruno, 'Bruno Reis'), { kind: 'TEAM_MEMBER_ADDED', ...person }],
      [by(ana, 'Ana Lima'), { kind: 'TEAM_MEMBER_REMOVED', ...person }],
      [
        by(ana, 'Ana Lima'),
        { kind: 'INVITATION_CREATED', invitationId, role: 'member', teamIds: [teamId] },
      ],
      [by(ana, 'Ana Lima'), { kind: 'TEAM_REMOVED', teamId }],
    ],
  )
})

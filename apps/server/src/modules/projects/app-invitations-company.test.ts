import assert from 'node:assert/strict'
import { test } from 'node:test'
import { APP_SESSION_HEADER, appHostOf, HostLabel } from '@conexus/contracts'
import {
  acceptInvitation,
  inviteMember,
  LIST_INVITATIONS,
  libraryCall,
  memberOn,
  removeMemberOf,
} from '../../platform/identity/test-library.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { CARLA, call, personOn } from '../../testing/test-hub.ts'
import { PEDIDOS, sessionOf } from '../apps/test-handoff.ts'
import { appCompany, ROLES } from './test-app-company.ts'
import {
  accept,
  count,
  createdPassword,
  DAVI,
  EDU,
  ENTRY,
  invited,
  link,
  refused,
} from './test-app-invitations.ts'

/** Who the published app is told is calling, in a session the person opens on it now. */
async function opened(hub: Hub, person: Person) {
  const session = await sessionOf(hub, person, PEDIDOS)
  const checked = await hub.edge.inject({
    method: 'GET',
    url: `/api/app-sessions/current?host=${PEDIDOS}`,
    headers: { [APP_SESSION_HEADER]: session },
  })
  assert.equal(checked.statusCode, 200, checked.body)
  return Object(checked.json())
}

function declined(hub: Hub, invitationId: string, revision = 0) {
  return hub.app.inject({
    method: 'PUT',
    url: `/api/invitations/${invitationId}/declination`,
    headers: ENTRY,
    payload: JSON.stringify({ revision }),
  })
}

test('o convite da empresa deixa os de app abertos', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, companyId } = c
  const estoqueId = await c.projectNamed('Estoque')
  await c.release(estoqueId, ROLES)
  const carla = await personOn(hub, CARLA)
  const forPedidos = await invited(c, CARLA.email)
  // Another app's invitation for the same address leaves the first open.
  const forEstoque = await invited(c, CARLA.email, 'gerente', `${c.projects}/${estoqueId}/access`)
  assert.equal((await link(hub, carla, forPedidos)).kind, 'INVITED')

  // The company's own routes do not see an app's invitation.
  const invitations = `/api/companies/${companyId}/invitations`
  const renewed = await call(hub, ana, 'PUT', `${invitations}/${forPedidos}`, { revision: 0 })
  const canceled = await call(hub, ana, 'DELETE', `${invitations}/${forPedidos}`, { revision: 0 })
  assert.deepEqual([renewed, canceled].map(refused), Array(2).fill([404, 'NOT_FOUND']))
  function list() {
    return libraryCall(hub, ana, {
      method: 'GET',
      url: `${LIST_INVITATIONS}?organizationId=${companyId}`,
    })
  }
  assert.deepEqual((await list()).json(), [])

  // The company's invitation for the same e-mail leaves the apps' invitations open: an app's list
  // is not the company's.
  const company = await inviteMember(hub, ana, {
    email: CARLA.email,
    role: 'member',
    organizationId: companyId,
  })
  assert.equal(company.statusCode, 200, company.body)
  for (const id of [forPedidos, forEstoque]) {
    assert.equal((await link(hub, carla, id)).kind, 'INVITED')
  }
  assert.deepEqual(
    await hub.test.asOwner(`select status from projects.app_invitation order by project_id`),
    [{ status: 'pending' }, { status: 'pending' }],
  )
  assert.deepEqual(
    Object.values((await list()).json()).map((each) => Object(each).email),
    [CARLA.email],
  )

  // She accepts both and opens the published app with the role its invitation gave.
  const joined = await acceptInvitation(hub, carla, String(Object(company.json()).id))
  assert.equal(joined.statusCode, 200, joined.body)
  await c.accept(carla, forPedidos)
  const { caller } = await opened(hub, carla)
  assert.deepEqual(caller.access, { kind: 'USER', role: 'vendedor' })
})

test('o convite à empresa como Desenvolvedora, com o Projeto não compartilhado, também deixa o de app', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, companyId } = c
  const carla = await personOn(hub, CARLA)
  const forPedidos = await invited(c, CARLA.email)
  const company = await inviteMember(hub, ana, {
    email: CARLA.email,
    role: 'developer',
    organizationId: companyId,
  })
  assert.equal(company.statusCode, 200, company.body)
  const joined = await acceptInvitation(hub, carla, String(Object(company.json()).id))
  assert.equal(joined.statusCode, 200, joined.body)
  await c.accept(carla, forPedidos)
  const { caller } = await opened(hub, carla)
  assert.deepEqual(caller.access, { kind: 'USER', role: 'vendedor' })
})

test('tirar o acesso fecha o convite pendente', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, access } = c
  const carla = await personOn(hub, CARLA)
  const invitationId = await invited(c, CARLA.email)
  assert.equal((await link(hub, carla, invitationId)).kind, 'INVITED')
  const taken = await call(hub, ana, 'DELETE', `${access}/${carla.id}`)
  assert.equal(taken.statusCode, 204)
  assert.deepEqual(await link(hub, carla, invitationId), { kind: 'CLOSED', state: 'CANCELED' })
  assert.deepEqual(refused(await accept(hub, carla, invitationId)), [422, 'INVITATION_CLOSED'])
  assert.deepEqual(await count(hub, 'projects.app_access'), [{ n: 0 }])
})

test('quem sai da empresa leva os convites de app que mandou', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, companyId } = c
  const davi = await memberOn(hub, companyId, DAVI, 'admin')
  const made = await c.invite(davi, CARLA.email, 'vendedor')
  assert.equal(made.statusCode, 201, made.body)
  await invited(c, EDU.email)
  const removed = await removeMemberOf(hub, ana, companyId, davi.id)
  assert.equal(removed.statusCode, 200, removed.body)
  const rows = await hub.test.asOwner(
    `select email, status from projects.app_invitation order by email`,
  )
  assert.deepEqual(rows, [
    { email: CARLA.email, status: 'canceled' },
    { email: EDU.email, status: 'pending' },
  ])
})

test('Seus apps', async (t) => {
  const c = await appCompany(t)
  const { hub } = c
  const address = appHostOf({ label: HostLabel.parse(PEDIDOS), appsDomain: hub.config.appsDomain })
  const estoqueId = await c.projectNamed('Estoque')
  await c.release(estoqueId, ROLES)
  const carla = await personOn(hub, CARLA)
  async function apps() {
    return Object((await call(hub, carla, 'GET', '/api/apps')).json())
  }
  assert.deepEqual(await apps(), { apps: [] })
  assert.equal((await accept(hub, carla, await invited(c, CARLA.email))).statusCode, 200)
  assert.deepEqual(await apps(), {
    apps: [{ projectName: 'Pedidos', companyName: 'Empresa A', address }],
  })
  const forEstoque = await invited(c, CARLA.email, 'gerente', `${c.projects}/${estoqueId}/access`)
  assert.equal((await accept(hub, carla, forEstoque)).statusCode, 200)
  const { apps: both } = await apps()
  assert.deepEqual(both.map((app: { projectName: string }) => app.projectName).sort(), [
    'Estoque',
    'Pedidos',
  ])
  const signedOut = await hub.app.inject({ method: 'GET', url: '/api/apps' })
  assert.equal(signedOut.statusCode, 401)
})

test('o convite de app vencido não dá o app', async (t) => {
  const c = await appCompany(t)
  const { hub } = c
  const carla = await personOn(hub, CARLA)
  const forCarla = await invited(c, CARLA.email)
  const forDavi = await invited(c, DAVI.email)
  await hub.test.asOwner(
    `update projects.app_invitation set expires_at = now() - interval '1 second' where id = any($1)`,
    [[forCarla, forDavi]],
  )
  assert.deepEqual(await link(hub, carla, forCarla), { kind: 'CLOSED', state: 'EXPIRED' })
  assert.deepEqual(await link(hub, undefined, forDavi), { kind: 'CLOSED', state: 'EXPIRED' })
  assert.deepEqual(refused(await accept(hub, carla, forCarla)), [422, 'INVITATION_CLOSED'])
  assert.deepEqual(refused(await createdPassword(hub, DAVI.name, forDavi)), [
    422,
    'INVITATION_CLOSED',
  ])
  assert.deepEqual(await count(hub, 'projects.app_access'), [{ n: 0 }])
  const users = await hub.test.asOwner(
    `select count(*)::int as n from auth.user where email = $1`,
    [DAVI.email],
  )
  assert.deepEqual(users, [{ n: 0 }])
})

test('a senha do convidado: com conta, 409; o revision velho, 412; recusar fecha o link', async (t) => {
  const c = await appCompany(t)
  const { hub } = c
  await personOn(hub, CARLA)
  const forCarla = await invited(c, CARLA.email)
  const forDavi = await invited(c, DAVI.email)
  assert.deepEqual(refused(await createdPassword(hub, 'Carla', forCarla)), [
    409,
    'INVITATION_PASSWORD_EXISTS',
  ])
  assert.deepEqual(refused(await createdPassword(hub, DAVI.name, forDavi, 7)), [
    412,
    'INVITATION_STALE',
  ])
  const users = `auth."user" where email = '${DAVI.email}'`
  assert.deepEqual(await count(hub, users), [{ n: 0 }])
  assert.equal((await createdPassword(hub, DAVI.name, forDavi)).statusCode, 204)
  // The password moved the revision on: the link read before is stale.
  assert.deepEqual(refused(await declined(hub, forDavi, 0)), [412, 'INVITATION_STALE'])
  assert.equal((await declined(hub, forDavi, 1)).statusCode, 204)
  assert.equal((await declined(hub, forDavi, 1)).statusCode, 204)
  assert.deepEqual(await link(hub, undefined, forDavi), { kind: 'CLOSED', state: 'DECLINED' })
})

test('o convite de app: o ritmo e as tentativas do link', async (t) => {
  const c = await appCompany(t)
  const { hub } = c
  for (let i = 0; i < 10; i += 1) await invited(c, `pessoa${i}@example.test`)
  const eleventh = await c.invite(c.ana, 'pessoa10@example.test', 'vendedor')
  assert.deepEqual(refused(eleventh), [429, 'INVITATIONS_EXCEEDED'])
  const target = String(
    (await hub.test.asOwner(`select id from projects.app_invitation limit 1`))[0]?.id,
  )
  for (let i = 0; i < 10; i += 1) assert.equal((await declined(hub, target)).statusCode, 204)
  assert.deepEqual(refused(await declined(hub, target)), [429, 'SIGN_IN_ATTEMPTS_EXCEEDED'])
})

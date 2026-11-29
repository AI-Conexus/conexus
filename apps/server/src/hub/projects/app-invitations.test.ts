import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appHostOf, HostLabel } from '@conexus/hub-api'
import { TEST_ORIGIN } from '../../platform/test-database.ts'
import { browser, frameHandoff, PEDIDOS, PEDIDOS_PREVIA } from '../apps/test-handoff.ts'
import type { Hub, Person } from '../identity/test-hub.ts'
import { CARLA, call, codeOf, memberOn, personOn, post } from '../identity/test-hub.ts'
import { appCompany, ROLES } from './test-app-company.ts'

const DAVI = { name: 'Davi Costa', email: 'davi@example.test' }
const EDU = { name: 'Edu Melo', email: 'edu@example.test' }
const ENTRY = {
  origin: TEST_ORIGIN,
  'content-type': 'application/json',
  'cf-connecting-ip': '203.0.113.9',
}

type AppCompany = Awaited<ReturnType<typeof appCompany>>

function refused(response: { statusCode: number; json(): unknown }) {
  return [response.statusCode, codeOf(response)]
}

async function invited(
  c: AppCompany,
  email: string,
  role: string | null = 'vendedor',
  at?: string,
) {
  const made = await c.invite(c.ana, email, role, undefined, at)
  assert.equal(made.statusCode, 201, made.body)
  return String(Object(made.json()).invitation.id)
}

function accept(hub: Hub, person: Person, invitationId: string, revision = 0) {
  return call(hub, person, 'PUT', `/api/app-invitations/${invitationId}/acceptance`, { revision })
}

async function link(hub: Hub, person: Person | undefined, invitationId: string) {
  const read = await hub.app.inject({
    method: 'GET',
    url: `/api/app-invitations/${invitationId}`,
    headers: person ? { cookie: person.cookie } : {},
  })
  assert.equal(read.statusCode, 200, read.body)
  return Object(read.json()).invitation
}

function createdPassword(hub: Hub, name: string, invitationId: string, revision = 0) {
  return hub.app.inject({
    method: 'PUT',
    url: `/api/app-invitations/${invitationId}/password`,
    headers: ENTRY,
    payload: JSON.stringify({ name, password: 'senha-nova-1', revision }),
  })
}

function declined(hub: Hub, invitationId: string, revision = 0) {
  return hub.app.inject({
    method: 'PUT',
    url: `/api/app-invitations/${invitationId}/declination`,
    headers: ENTRY,
    payload: JSON.stringify({ revision }),
  })
}

async function signedInAs(hub: Hub, email: string): Promise<Person> {
  const signed = await hub.app.inject({
    method: 'POST',
    url: '/api/auth/sign-in/email',
    headers: ENTRY,
    payload: JSON.stringify({ email, password: 'senha-nova-1' }),
  })
  assert.equal(signed.statusCode, 200, signed.body)
  return { id: '', cookie: String(signed.headers['set-cookie']).split(';')[0] ?? '' }
}

function count(hub: Hub, from: string) {
  return hub.test.asOwner(`select count(*)::int as n from ${from}`)
}

test('o convite de app mora em Projetos', async (t) => {
  const c = await appCompany(t)
  const { hub, projectId, companyId } = c
  const id = await invited(c, CARLA.email)
  const rows = await hub.test.asOwner(
    `select id, company_id, project_id, email, role, status, inviter_id from projects.app_invitation`,
  )
  assert.deepEqual(rows, [
    {
      id,
      company_id: companyId,
      project_id: projectId,
      email: CARLA.email,
      role: 'vendedor',
      status: 'pending',
      inviter_id: c.ana.id,
    },
  ])
  assert.deepEqual(await count(hub, 'auth.invitation'), [{ n: 0 }])
  const columns = await hub.test.asOwner(
    `select column_name from information_schema.columns
      where table_schema = 'auth' and table_name = 'invitation'
        and column_name in ('project_id', 'app_role')`,
  )
  assert.deepEqual(columns, [])
})

test('aceitar dá o app e não a empresa', async (t) => {
  const c = await appCompany(t)
  const { hub, companyId, projects, projectId } = c
  const carla = await personOn(hub, CARLA)
  const address = appHostOf({ label: HostLabel.parse(PEDIDOS), appsDomain: hub.config.appsDomain })
  const forCarla = await invited(c, CARLA.email)
  const forDavi = await invited(c, DAVI.email, 'gerente')
  const entry = { projectName: 'Pedidos', companyName: 'Empresa A', address }

  // Carla has an account: the link shows the app, with no company role.
  const { expiresAt, ...open } = await link(hub, carla, forCarla)
  assert.ok(Number.isFinite(Date.parse(expiresAt)))
  assert.deepEqual(open, {
    kind: 'INVITED',
    revision: 0,
    company: { id: companyId, name: 'Empresa A' },
    app: { projectName: 'Pedidos' },
    inviterName: 'Ana Lima',
  })
  // Davi has none: he creates the password from the link, signs in and accepts.
  assert.equal((await link(hub, undefined, forDavi)).kind, 'NEW')
  const set = await createdPassword(hub, DAVI.name, forDavi)
  assert.equal(set.statusCode, 204, set.body)
  const davi = await signedInAs(hub, DAVI.email)
  const opened = await link(hub, davi, forDavi)
  assert.equal(opened.app.projectName, 'Pedidos')

  for (const [person, invitationId, revision] of [
    [carla, forCarla, 0],
    [davi, forDavi, opened.revision],
  ] as const) {
    const accepted = await accept(hub, person, invitationId, revision)
    assert.equal(accepted.statusCode, 200, accepted.body)
    assert.deepEqual(accepted.json(), { company: { id: companyId, name: 'Empresa A' }, app: entry })
    const again = await accept(hub, person, invitationId, revision)
    assert.deepEqual([again.statusCode, again.body], [200, accepted.body])
    // No member: the company's lists and the Prévia are closed to them.
    const companies = await call(hub, person, 'GET', '/api/companies')
    assert.deepEqual(Object(companies.json()).companies, [])
    const closed = [
      await call(hub, person, 'GET', projects),
      await call(hub, person, 'GET', `${projects}/${projectId}`),
      await call(hub, person, 'GET', `/api/companies/${companyId}/members`),
      await frameHandoff(hub, person, { host: PEDIDOS_PREVIA, binding: browser().hash }),
    ]
    assert.deepEqual(closed.map(refused), Array(4).fill([404, 'NOT_FOUND']))
    const joined = await link(hub, person, invitationId)
    assert.deepEqual(joined, {
      kind: 'JOINED',
      company: { id: companyId, name: 'Empresa A' },
      app: entry,
    })
  }
  const members = `select count(*)::int as n from auth.member m join auth."user" u on u.id = m.user_id
    where u.email in ('${CARLA.email}', '${DAVI.email}')`
  assert.deepEqual(await hub.test.asOwner(members), [{ n: 0 }])
  assert.deepEqual(await count(hub, 'projects.app_access'), [{ n: 2 }])
  const statuses = await hub.test.asOwner(
    `select status, revision from projects.app_invitation order by email`,
  )
  assert.deepEqual(statuses, [
    { status: 'accepted', revision: 1 },
    { status: 'accepted', revision: 2 },
  ])

  // The Projeto marked for deletion gives nothing to accept.
  const edu = await personOn(hub, EDU)
  const forEdu = await invited(c, EDU.email)
  await hub.test.asOwner(`update projects.project set deleting_since = now() where id = $1`, [
    projectId,
  ])
  assert.deepEqual(refused(await accept(hub, edu, forEdu)), [422, 'INVITATION_CLOSED'])
  assert.deepEqual(await count(hub, 'projects.app_access'), [{ n: 2 }])
})

test('o link de outro e-mail não abre', async (t) => {
  const c = await appCompany(t)
  const { hub, projects, projectId } = c
  const davi = await personOn(hub, DAVI)
  const forCarla = await invited(c, CARLA.email)

  // Another session sees only its own address, and cannot accept, decline or set a password.
  assert.deepEqual(await link(hub, davi, forCarla), { kind: 'OTHER', signedInAs: DAVI.email })
  assert.deepEqual(refused(await accept(hub, davi, forCarla)), [404, 'NOT_FOUND'])
  const asDavi = await hub.app.inject({
    method: 'PUT',
    url: `/api/app-invitations/${forCarla}/declination`,
    headers: { ...ENTRY, cookie: davi.cookie },
    payload: JSON.stringify({ revision: 0 }),
  })
  assert.deepEqual(refused(asDavi), [404, 'NOT_FOUND'])
  // A link that names no invitation, and an id of the company's own invitations, is not found.
  const unknown = await hub.app.inject({
    method: 'GET',
    url: `/api/app-invitations/${'a'.repeat(32)}`,
  })
  assert.deepEqual(refused(unknown), [404, 'NOT_FOUND'])
  assert.deepEqual(await hub.test.asOwner(`select status from projects.app_invitation`), [
    { status: 'pending' },
  ])
  assert.deepEqual(await count(hub, 'projects.app_access'), [{ n: 0 }])

  // The invitation of another Projeto's route does not cancel it either.
  const other = await c.projectNamed('Estoque')
  await c.release(other, ROLES)
  const wrong = await call(
    hub,
    c.ana,
    'DELETE',
    `${projects}/${other}/access/invitations/${forCarla}`,
  )
  assert.deepEqual(refused(wrong), [404, 'NOT_FOUND'])
  const right = await call(
    hub,
    c.ana,
    'DELETE',
    `${projects}/${projectId}/access/invitations/${forCarla}`,
  )
  assert.equal(right.statusCode, 204)
})

test('o convite da empresa cancela os de app', async (t) => {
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
  const listed = await call(hub, ana, 'GET', invitations)
  assert.deepEqual(Object(listed.json()).invitations, [])

  // The company's invitation for the same e-mail takes the app's invitations out (E1).
  const company = await post(hub, ana, invitations, { email: CARLA.email, role: 'member' })
  assert.equal(company.statusCode, 201, company.body)
  for (const id of [forPedidos, forEstoque]) {
    assert.deepEqual(await link(hub, carla, id), { kind: 'CLOSED', state: 'CANCELED' })
  }
  assert.deepEqual(
    await hub.test.asOwner(`select status from projects.app_invitation order by project_id`),
    [{ status: 'canceled' }, { status: 'canceled' }],
  )
  const after = await call(hub, ana, 'GET', invitations)
  assert.deepEqual(
    Object(after.json()).invitations.map((each: { email: string }) => each.email),
    [CARLA.email],
  )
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
  const removed = await call(hub, ana, 'DELETE', `/api/companies/${companyId}/members/${davi.id}`)
  assert.equal(removed.statusCode, 204, removed.body)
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

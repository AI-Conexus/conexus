import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appHostOf, HostLabel } from '@conexus/contracts'
import { browser, frameHandoff, PEDIDOS, PEDIDOS_PREVIA } from '../../modules/apps/test-handoff.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { CARLA, call, personOn } from '../../testing/test-hub.ts'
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

test('o link mandado antes da mudança de dono abre o convite de app migrado', async (t) => {
  const c = await appCompany(t)
  const { hub, companyId, projectId } = c
  const carla = await personOn(hub, CARLA)
  // The row as the copy of 20261128235041 leaves it: the id of the e-mail already sent.
  const mailed = 'MigradoDeAuthInvitation000000001'
  await hub.test.asOwner(
    `insert into projects.app_invitation
      (id, company_id, project_id, email, role, status, expires_at, inviter_id, attempt_key, mailed_at)
      values ($1, $2, $3, $4, 'vendedor', 'pending', now() + interval '1 day', $5, 'antes', now())`,
    [mailed, companyId, projectId, CARLA.email, c.ana.id],
  )
  assert.equal((await link(hub, undefined, mailed)).kind, 'HAS_PASSWORD')
  const open = await link(hub, carla, mailed)
  assert.deepEqual([open.kind, open.app], ['INVITED', { projectName: 'Pedidos' }])
  const accepted = await accept(hub, carla, mailed)
  assert.equal(accepted.statusCode, 200, accepted.body)
  assert.equal(Object(accepted.json()).app.projectName, 'Pedidos')
  assert.deepEqual(await count(hub, 'projects.app_access'), [{ n: 1 }])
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
    url: `/api/invitations/${forCarla}/declination`,
    headers: { ...ENTRY, cookie: davi.cookie },
    payload: JSON.stringify({ revision: 0 }),
  })
  assert.deepEqual(refused(asDavi), [404, 'NOT_FOUND'])
  // A link that names no invitation, and an id of the company's own invitations, is not found.
  const unknown = await hub.app.inject({
    method: 'GET',
    url: `/api/invitations/${'a'.repeat(32)}`,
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

test('cancelar um convite de app de novo responde igual e não registra outra vez', async (t) => {
  const c = await appCompany(t)
  const url = `${c.access}/invitations/${await invited(c, CARLA.email)}`
  const audit = 'select count(*) from audit.admin_entry'
  assert.equal((await call(c.hub, c.ana, 'DELETE', url)).statusCode, 204)
  const recorded = await c.hub.test.asOwner(audit)
  assert.equal((await call(c.hub, c.ana, 'DELETE', url)).statusCode, 204)
  assert.deepEqual(await c.hub.test.asOwner(audit), recorded)
})

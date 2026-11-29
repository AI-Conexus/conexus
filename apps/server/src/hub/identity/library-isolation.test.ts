import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WRITE_HEADERS } from '../../platform/test-database.ts'
import {
  PASSWORD,
  plantCompany,
  memberOn,
  personOn,
  id,
  hubOn,
  call,
  ANA_OWNER,
  BRUNO,
  CARLA,
} from './test-hub.ts'
import type { Hub, Person } from './test-hub.ts'

type Endpoint = {
  path?: string
  options: { method?: string | string[]; metadata?: { SERVER_ONLY?: boolean } }
}

// What the screens call today, and the counting endpoints the Hub's own routes call through the handler
// until the cards that remove them (U3, U4); `/callback/:id` and `/reset-password/:token` cannot be
// named in `disabledPaths`, which matches the literal path.
const OPEN = new Set([
  '/get-session',
  '/sign-in/email',
  '/sign-out',
  '/request-password-reset',
  '/reset-password',
  '/invitation-password-attempt',
  '/invitation-declination-attempt',
  '/password-recovery-attempt',
  '/callback/:id',
  '/reset-password/:token',
])

function httpEndpoints(hub: Hub) {
  const found: { path: string; method: 'GET' | 'POST' }[] = []
  for (const endpoint of Object.values(hub.auth.api as unknown as Record<string, Endpoint>)) {
    if (endpoint.path === undefined || endpoint.options.metadata?.SERVER_ONLY) continue
    const methods = [endpoint.options.method ?? 'POST'].flat()
    for (const method of methods)
      found.push({ path: endpoint.path, method: method === 'GET' ? 'GET' : 'POST' })
  }
  return found
}

test('só a lista abre: cada endpoint da biblioteca fora dela responde 404, e um plugin novo precisa ser listado', async (t) => {
  const hub = await hubOn(t)
  const endpoints = httpEndpoints(hub)
  assert.ok(endpoints.length > 70, `only ${endpoints.length} endpoints found`)
  const mistaken: string[] = []
  for (const { path, method } of endpoints) {
    const response = await hub.app.inject({
      method,
      url: `/api/auth${path.replace(/:\w+/g, 'x')}`,
      headers: WRITE_HEADERS,
      ...(method === 'POST' ? { payload: '{}' } : {}),
    })
    const closed = response.statusCode === 404
    if (closed === OPEN.has(path)) mistaken.push(`${method} ${path} -> ${response.statusCode}`)
  }
  assert.deepEqual(mistaken, [])
})

test('só a lista abre: a barra final, a consulta e a codificação não reabrem um caminho fechado', async (t) => {
  const hub = await hubOn(t)
  for (const url of [
    '/api/auth/sign-up/email/',
    '/api/auth/sign-up/email?a=1',
    '/api/auth//sign-up/email',
    '/api/auth/sign-up/%65mail',
    '/api/auth/sign-up/email%2F',
    '/api/auth/admin/list-users/',
    '/api/auth/./admin/list-users',
  ]) {
    const response = await hub.app.inject({
      method: 'POST',
      url,
      headers: WRITE_HEADERS,
      payload: JSON.stringify({ email: 'novo@example.test', name: 'Novo', password: PASSWORD }),
    })
    assert.equal(response.statusCode, 404, url)
  }
  assert.deepEqual(await hub.test.asOwner('select id from auth.user'), [])
})

test('o cadastro é recusado pela opção da biblioteca mesmo fora do roteador', async (t) => {
  const hub = await hubOn(t)
  await assert.rejects(
    hub.auth.api.signUpEmail({
      body: { email: 'novo@example.test', name: 'Novo', password: PASSWORD },
    }),
    (error: unknown) => Object(Object(error).body).code === 'EMAIL_PASSWORD_SIGN_UP_DISABLED',
  )
})

async function invitedTo(hub: Hub, companyId: string, email: string, inviterId: string) {
  const invitationId = id()
  await hub.test.asOwner(
    `insert into auth.invitation (id, company_id, email, role, status, expires_at, created_at, inviter_id, attempt_key)
      values ($1, $2, $3, 'member', 'pending', now() + interval '1 day', now(), $4, $1)`,
    [invitationId, companyId, email, inviterId],
  )
  return invitationId
}

type Attack = [string, (as: Persons) => Promise<unknown>]
type Persons = { ana: Person; davi: Person; bruno: Person }

test('21 ataques, 21 recusas: com as tabelas sem política, a biblioteca ainda recusa o que cruza empresas', async (t) => {
  const hub = await hubOn(t)
  const ana = await personOn(hub, ANA_OWNER)
  const carla = await personOn(hub, CARLA)
  const davi = await personOn(hub, { name: 'Davi', email: 'davi@example.test' })
  const bruno = await personOn(hub, BRUNO)
  const acme = await plantCompany(hub.test, ana.id, 'Acme')
  const beta = await plantCompany(hub.test, carla.id, 'Beta')
  await memberOn(hub, acme, { name: 'Eva', email: 'eva@example.test' }, 'member')
  const [carlaMember] = (await hub.test.asOwner('select id from auth.member where user_id = $1', [
    carla.id,
  ])) as { id: string }[]
  const daviInvitation = await invitedTo(hub, beta, 'davi@example.test', carla.id)
  const headers = (person: Person) => new Headers({ cookie: person.cookie })
  const as: Persons = { ana, davi, bruno }
  const api = hub.auth.api
  const attacks: Attack[] = [
    [
      'list-members Beta',
      () => api.listMembers({ headers: headers(ana), query: { organizationId: beta } }),
    ],
    [
      'get-full-organization Beta',
      () => api.getFullOrganization({ headers: headers(ana), query: { organizationId: beta } }),
    ],
    [
      'list-invitations Beta',
      () => api.listInvitations({ headers: headers(ana), query: { organizationId: beta } }),
    ],
    [
      'list-roles Beta',
      () => api.listOrgRoles({ headers: headers(ana), query: { organizationId: beta } }),
    ],
    [
      'invite into Beta',
      () =>
        api.createInvitation({
          headers: headers(ana),
          body: { email: 'x@example.test', role: 'member', organizationId: beta, attemptKey: id() },
        }),
    ],
    [
      'remove Carla naming Beta',
      () =>
        api.removeMember({
          headers: headers(ana),
          body: { memberIdOrEmail: carlaMember?.id ?? '', organizationId: beta },
        }),
    ],
    [
      'remove Carla naming Acme',
      () =>
        api.removeMember({
          headers: headers(ana),
          body: { memberIdOrEmail: carlaMember?.id ?? '', organizationId: acme },
        }),
    ],
    [
      'demote Carla naming Beta',
      () =>
        api.updateMemberRole({
          headers: headers(ana),
          body: { memberId: carlaMember?.id ?? '', role: 'member', organizationId: beta },
        }),
    ],
    [
      'demote Carla naming Acme',
      () =>
        api.updateMemberRole({
          headers: headers(ana),
          body: { memberId: carlaMember?.id ?? '', role: 'member', organizationId: acme },
        }),
    ],
    [
      'cancel Beta invitation',
      () => api.cancelInvitation({ headers: headers(ana), body: { invitationId: daviInvitation } }),
    ],
    [
      'accept invitation addressed to Davi',
      () => api.acceptInvitation({ headers: headers(ana), body: { invitationId: daviInvitation } }),
    ],
    [
      'get invitation addressed to Davi',
      () => api.getInvitation({ headers: headers(ana), query: { id: daviInvitation } }),
    ],
    [
      'set-active Beta',
      () => api.setActiveOrganization({ headers: headers(ana), body: { organizationId: beta } }),
    ],
    [
      'create-role in Beta',
      () =>
        api.createOrgRole({
          headers: headers(ana),
          body: {
            role: 'x',
            permission: { project: ['create'] },
            organizationId: beta,
            additionalFields: { label: 'X' },
          },
        }),
    ],
    [
      'update Beta name',
      () =>
        api.updateOrganization({
          headers: headers(ana),
          body: { data: { name: 'Hacked' }, organizationId: beta },
        }),
    ],
    [
      'delete Beta',
      () => api.deleteOrganization({ headers: headers(ana), body: { organizationId: beta } }),
    ],
    [
      'has-permission in Beta',
      async () => {
        const answer = await api.hasPermission({
          headers: headers(ana),
          body: { organizationId: beta, permissions: { project: ['create'] } },
        })
        assert.equal(answer.success, false)
        throw Object.assign(new Error('refused'), { statusCode: 403 })
      },
    ],
    [
      'Davi (invited only) list-members Beta',
      () => api.listMembers({ headers: headers(as.davi), query: { organizationId: beta } }),
    ],
    ['admin list-users (not admin)', () => api.listUsers({ headers: headers(ana), query: {} })],
    [
      'company data of Beta',
      async () => status(await call(hub, ana, 'GET', `/api/companies/${beta}/invitations`)),
    ],
    [
      'removed Bruno reads Acme data',
      async () => status(await call(hub, as.bruno, 'GET', `/api/companies/${acme}/invitations`)),
    ],
  ]
  assert.equal(attacks.length, 21)
  const passed: string[] = []
  for (const [name, attack] of attacks) {
    try {
      await attack(as)
      passed.push(name)
    } catch (error) {
      assert.ok(Number(Object(error).statusCode) >= 400, `${name}: ${String(error)}`)
    }
  }
  assert.deepEqual(passed, [])
  const owners = await hub.test.asOwner(
    `select user_id, role from auth.member where company_id = $1`,
    [beta],
  )
  assert.deepEqual(owners, [{ user_id: carla.id, role: 'owner' }])
  assert.deepEqual(await hub.test.asOwner(`select name from auth.company where id = $1`, [beta]), [
    { name: 'Beta' },
  ])
  assert.deepEqual(
    await hub.test.asOwner(`select status from auth.invitation where id = $1`, [daviInvitation]),
    [{ status: 'pending' }],
  )
})

function status(response: { statusCode: number }) {
  if (response.statusCode >= 400)
    throw Object.assign(new Error('refused'), { statusCode: response.statusCode })
  return response.statusCode
}

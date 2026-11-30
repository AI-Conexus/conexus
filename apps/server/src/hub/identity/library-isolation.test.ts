import assert from 'node:assert/strict'
import { test } from 'node:test'
import { WRITE_HEADERS } from '../../platform/test-database.ts'
import type { Hub } from './test-hub.ts'
import { hubOn, PASSWORD } from './test-hub.ts'
import { allAttacks, worldOn } from './test-library-attacks.ts'
import { CLOSED_TEAM_PATHS } from './test-teams.ts'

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
  '/invitation/password',
  '/invitation/decline',
  '/organization/invite-member',
  '/organization/accept-invitation',
  '/organization/cancel-invitation',
  '/organization/list-invitations',
  '/organization/remove-member',
  '/organization/update-member-role',
  '/organization/leave',
  '/organization/list-members',
  '/organization/has-permission',
  '/organization/create-team',
  '/organization/update-team',
  '/organization/remove-team',
  '/organization/add-team-member',
  '/organization/remove-team-member',
  '/callback/:id',
  '/reset-password/:token',
])

function isEndpoint(value: unknown): value is Endpoint {
  return typeof value === 'function' && 'options' in value && 'path' in value
}

function httpEndpoints(hub: Hub) {
  const found: { path: string; method: 'GET' | 'POST' }[] = []
  for (const endpoint of Object.values(hub.auth.api)) {
    if (!isEndpoint(endpoint)) continue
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

test('19 ataques, 19 recusas: com as tabelas sem política, a biblioteca ainda recusa o que cruza empresas', async (t) => {
  const hub = await hubOn(t)
  const world = await worldOn(hub)
  const { beta, carlaId, daviInvitation } = world
  const attacks = allAttacks(world)
  assert.equal(attacks.length, 19)
  const passed: string[] = []
  for (const [name, attack] of attacks) {
    try {
      await attack()
      passed.push(name)
    } catch (error) {
      const code = Number(Object(error).statusCode)
      assert.ok(code >= 400 && code < 500, `${name}: ${String(error)}`)
    }
  }
  assert.deepEqual(passed, [])
  const owners = await hub.test.asOwner(
    `select user_id, role from auth.member where company_id = $1`,
    [beta],
  )
  assert.deepEqual(owners, [{ user_id: carlaId, role: 'owner' }])
  assert.deepEqual(await hub.test.asOwner(`select name from auth.company where id = $1`, [beta]), [
    { name: 'Beta' },
  ])
  assert.deepEqual(
    await hub.test.asOwner(`select status from auth.invitation where id = $1`, [daviInvitation]),
    [{ status: 'pending' }],
  )
})

test('as quatro leituras e o grupo ativo da biblioteca respondem 404', async (t) => {
  const hub = await hubOn(t)
  const endpoints = httpEndpoints(hub)
  for (const path of CLOSED_TEAM_PATHS) {
    const found = endpoints.find((endpoint) => endpoint.path === path)
    assert.ok(found, `${path} is not an endpoint of the library`)
    const response = await hub.app.inject({
      method: found.method,
      url: `/api/auth${path}`,
      headers: WRITE_HEADERS,
      ...(found.method === 'POST' ? { payload: '{}' } : {}),
    })
    assert.equal(response.statusCode, 404, path)
  }
})

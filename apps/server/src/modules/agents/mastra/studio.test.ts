// biome-ignore-all lint/nursery/noUnsafeTypeAssertion: the Fastify instance, the session and the auth are doubles of what the Mastra provider reads (`api.getSession`, `user.id`); their library types are far wider
import assert from 'node:assert/strict'
import { after, before, mock, test } from 'node:test'
import { InMemoryStore } from '@mastra/core/storage'
import { hashPassword } from 'better-auth/crypto'
import Fastify from 'fastify'
import type { Hub } from '../../../testing/test-hub.ts'
import {
  ANA_ACCOUNT,
  hubWithLog,
  PASSWORD,
  read,
  SIGN_OUT,
  signedIn,
} from '../../../testing/test-hub.ts'
import { createMastra, mountStudio, studioAuth } from './index.ts'

// Mastra's auth warns once, with `console.warn`, that its enterprise login runs unlicensed for local
// development (`@mastra/core` `capabilities-c3152e85.js:306`, raised by `/api/auth/capabilities`).
// It concerns the local Studio only: the Hub's production never mounts these routes, and the API's auth
// does not read the license. The raw line fails the CI reporter, so the file reads it and expects only it.
const warned = mock.method(console, 'warn', () => undefined)
before(() => warned.mock.resetCalls())
after(() => {
  const lines = warned.mock.calls.map((call) => String(call.arguments[0]))
  warned.mock.restore()
  assert.ok(
    lines.every((line) => line.includes('MASTRA_LICENSE_KEY')),
    lines.join('\n'),
  )
})

async function studioHub(t: Parameters<typeof hubWithLog>[0]): Promise<Hub> {
  const hub = await hubWithLog(t, (config) => ({ ...config, studio: { company: 'dev' } }))
  await hub.test.asOwner(`insert into auth.user (id, name, email) values ($1, $2, $3)`, [
    ANA_ACCOUNT.id,
    ANA_ACCOUNT.name,
    ANA_ACCOUNT.email,
  ])
  await hub.test.asOwner(
    `insert into auth.account (id, account_id, provider_id, user_id, password, updated_at)
      values ('account-ana', $1, 'credential', $1, $2, now())`,
    [ANA_ACCOUNT.id, await hashPassword(PASSWORD)],
  )
  return hub
}

test('estúdio: sem o cookie do Hub as rotas do Mastra dão 401; com ele, 200 e o Builder na lista', async (t) => {
  const hub = await studioHub(t)
  for (const url of ['/api/agents', '/api/agent-controller']) {
    assert.equal((await hub.app.inject({ method: 'GET', url })).statusCode, 401)
  }
  const cookie = await signedIn(hub)
  const agents = await hub.app.inject({ method: 'GET', url: '/api/agents', headers: { cookie } })
  assert.equal(agents.statusCode, 200)
  assert.ok('builder' in Object(agents.json()))
  const controllers = await hub.app.inject({
    method: 'GET',
    url: '/api/agent-controller',
    headers: { cookie },
  })
  assert.equal(controllers.statusCode, 200)
})

test('estúdio: com a configuração de produção nenhuma rota do Mastra existe', async (t) => {
  const hub = await hubWithLog(t)
  for (const url of ['/api/agents', '/api/agent-controller', '/api/auth/capabilities']) {
    assert.equal((await hub.app.inject({ method: 'GET', url })).statusCode, 404, url)
  }
})

test('estúdio: o login do estúdio não oferece cadastro', async (t) => {
  const hub = await studioHub(t)
  const response = await hub.app.inject({ method: 'GET', url: '/api/auth/capabilities' })
  assert.equal(response.statusCode, 200)
  assert.equal(
    Reflect.get(Object(Reflect.get(Object(response.json()), 'login')), 'signUpEnabled'),
    false,
  )
})

test('estúdio: o login do estúdio entra pela origem localhost:3000, sem cadastro, e a CORS o deixa ler a resposta', async (t) => {
  const hub = await studioHub(t)
  const headers = { origin: 'http://localhost:3000', 'content-type': 'application/json' }
  const payload = JSON.stringify({ email: ANA_ACCOUNT.email, password: PASSWORD })
  const login = await hub.app.inject({
    method: 'POST',
    url: '/api/auth/credentials/sign-in',
    headers,
    payload,
  })
  assert.equal(login.statusCode, 200, login.body)
  assert.match(String(login.headers['set-cookie']), /__Host-conexus_session=/)
  const signUp = await hub.app.inject({
    method: 'POST',
    url: '/api/auth/credentials/sign-up',
    headers,
    payload: JSON.stringify({ email: 'novo@example.test', password: PASSWORD, name: 'Novo' }),
  })
  assert.ok(signUp.statusCode >= 400, `sign-up answered ${signUp.statusCode}`)
  const preflight = await hub.app.inject({
    method: 'OPTIONS',
    url: '/api/agents',
    headers: {
      origin: 'http://localhost:3000',
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'x-mastra-client-type,authorization',
    },
  })
  assert.equal(preflight.headers['access-control-allow-origin'], 'http://localhost:3000')
  assert.equal(preflight.headers['access-control-allow-credentials'], 'true')
  assert.match(String(preflight.headers['access-control-allow-headers']), /x-mastra-client-type/)
})

test('estúdio: o Hub continua dono do que é dele ao lado das rotas do Mastra', async (t) => {
  const hub = await studioHub(t)
  const cookie = await signedIn(hub)
  assert.equal((await read(hub, cookie)).statusCode, 200)
  const noOrigin = await hub.app.inject({
    method: 'POST',
    url: SIGN_OUT,
    headers: { cookie, 'content-type': 'application/json' },
    payload: '{}',
  })
  assert.equal(noOrigin.statusCode, 403)
  assert.equal((await hub.app.inject({ method: 'GET', url: '/api/nao-existe' })).statusCode, 404)
})

test('estúdio: a conversa fica com a pessoa da sessão na empresa do estúdio, seja qual for o resource do cliente', async () => {
  const provider = await studioAuth(Fastify() as never, 'dev')
  const user = { user: { id: 'person-ana' }, session: {} } as never
  assert.equal(provider.mapUserToResourceId?.(user), 'company:dev:person:person-ana')
})

test('estúdio: toda rota que o escopo do estúdio registra responde 401 sem cookie, salvo /api/auth/*', async (t) => {
  const app = Fastify()
  t.after(() => app.close())
  const routes: { method: string; url: string }[] = []
  app.addHook('onRoute', (route) => {
    for (const method of [route.method].flat()) routes.push({ method, url: route.url })
  })
  const auth = { api: { getSession: async () => null }, $context: Promise.resolve({}) }
  const log = { info: () => undefined, error: () => undefined }
  const mastra = createMastra({ storage: new InMemoryStore(), log, schedulerTickMs: undefined })
  await mountStudio(app, { mastra, auth: auth as never, company: 'dev' })
  await app.ready()
  const guarded = routes.filter(
    ({ method, url }) => method !== 'HEAD' && method !== 'OPTIONS' && !url.startsWith('/api/auth/'),
  )
  assert.ok(guarded.length > 50, `the scope registered ${guarded.length} guarded routes`)
  const open: string[] = []
  for (const { method, url } of guarded) {
    const response = await app.inject({
      method: method as 'GET',
      url: url.replace(/:[A-Za-z]+/g, 'x'),
    })
    if (response.statusCode !== 401) open.push(`${method} ${url} ${response.statusCode}`)
  }
  // RFC 9728 metadata that names the MCP route and holds no data of the Hub; the one deviation from criterion 6.
  // The MCP server card is turned off (`createMastra`): its route stays registered and serves nothing.
  assert.deepEqual(open, [
    'GET /api/mcp/server-card 404',
    'POST /api/mcp/server-card 404',
    'PUT /api/mcp/server-card 404',
    'DELETE /api/mcp/server-card 404',
    'PATCH /api/mcp/server-card 404',
    'GET /.well-known/oauth-protected-resource 200',
    'GET /.well-known/oauth-protected-resource/api/mcp 200',
  ])
})

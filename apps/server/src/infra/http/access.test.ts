import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { FastifyContextConfig } from 'fastify'
import Fastify from 'fastify'
import { TEST_ORIGIN } from '../../testing/test-database.ts'
import type { SessionReader } from './access.ts'
import { installAccess, installEdgeAccess } from './access.ts'

type Route = {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE'
  url: string
  config?: FastifyContextConfig
}

const SIGNED_OUT: SessionReader = async () => ({ kind: 'SIGNED_OUT' })

/** A route of the Hub's API scope, or a page outside it. */
async function start(route: Route, onHandle: () => void = () => undefined, page = false) {
  const app = Fastify({ exposeHeadRoutes: false })
  async function handler() {
    onHandle()
    return { ok: true }
  }
  if (page) app.route({ ...route, handler })
  else
    await app.register(async (api) => {
      installAccess(api, { publicOrigin: TEST_ORIGIN, readSession: SIGNED_OUT })
      api.route({ ...route, handler })
    })
  await app.ready()
  return app
}

test('sessão: uma rota que não diz nada pede sessão (S48)', async () => {
  let handled = false
  const app = await start({ method: 'GET', url: '/api/orphan' }, () => {
    handled = true
  })
  const response = await app.inject({ method: 'GET', url: '/api/orphan' })
  assert.equal(response.json().code, 'SESSION_REQUIRED')
  assert.equal(handled, false)
})

test('borda: uma rota edge na escuta pública, ou outra na de borda, o servidor não sobe (S48)', async () => {
  const edge = { method: 'POST', url: '/api/app-sessions', config: { edge: true } } as const
  await assert.rejects(start(edge), /edge route does not live on the public listener/)
  const onEdge = Fastify({ exposeHeadRoutes: false })
  installEdgeAccess(onEdge)
  const other = { method: 'GET', url: '/api/other', config: { session: 'none' } } as const
  assert.throws(
    () => onEdge.route({ ...other, handler: async () => ({}) }),
    /only an edge route lives on the edge listener/,
  )
})

test('borda: a rota edge responde sem sessão, cookie nem Origin', async () => {
  let handled = 0
  const app = Fastify({ exposeHeadRoutes: false })
  installEdgeAccess(app)
  app.route({
    method: 'POST',
    url: '/api/app-sessions',
    config: { edge: true },
    handler: async () => {
      handled++
      return { ok: true }
    },
  })
  const answer = await app.inject({ method: 'POST', url: '/api/app-sessions', payload: {} })
  assert.equal(answer.statusCode, 200)
  assert.equal(handled, 1)
})

const NAVIGATIONS: [string, Record<string, string>, number | string][] = [
  [
    'a navegação vinda de outro site',
    { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' },
    200,
  ],
  ['um navegador sem Fetch Metadata', {}, 200],
  [
    'um fetch de outro site',
    { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'cors', 'sec-fetch-dest': 'empty' },
    'REQUEST_ORIGIN_REFUSED',
  ],
  [
    'uma moldura de outro site',
    { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe' },
    'REQUEST_ORIGIN_REFUSED',
  ],
  ['um no-cors só com o modo', { 'sec-fetch-mode': 'no-cors' }, 'REQUEST_ORIGIN_REFUSED'],
]
for (const [name, headers, expected] of NAVIGATIONS) {
  test(`passagem: só uma navegação de documento; ${name}: ${expected}`, async () => {
    let handled = false
    const route = {
      method: 'GET',
      url: '/apps/open',
      config: { session: 'optional', navigation: true },
    } as const
    const app = await start(route, () => {
      handled = true
    })
    const response = await app.inject({ method: 'GET', url: '/apps/open', headers })
    if (typeof expected === 'number') {
      assert.equal(response.statusCode, expected)
      assert.equal(handled, true)
    } else {
      assert.equal(response.json().code, expected)
      assert.equal(handled, false)
    }
  })
}

test('aceita uma rota pública em /api/', async () => {
  const app = await start({ method: 'GET', url: '/api/ok', config: { session: 'none' } })
  const response = await app.inject({ method: 'GET', url: '/api/ok' })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(response.json(), { ok: true })
})

const WRITE = {
  method: 'PUT',
  url: '/api/entry',
  headers: {
    origin: 'https://hub.example.test',
    'content-type': 'application/json',
    'cf-connecting-ip': '203.0.113.7',
  },
  payload: '{}',
} as const

test('entrada: a escrita da página do Hub, em JSON e com o endereço do cliente, passa', async () => {
  const app = await start({
    method: 'PUT',
    url: '/api/entry',
    config: { session: 'none', clientAddress: true },
  })
  const response = await app.inject(WRITE)
  assert.equal(response.statusCode, 200)
})

const REFUSED: [string, Record<string, string | undefined>, string][] = [
  ['sem Origin', { origin: undefined }, 'REQUEST_ORIGIN_REFUSED'],
  ['de outro site', { origin: 'https://other.example.test' }, 'REQUEST_ORIGIN_REFUSED'],
  ['cross-site', { 'sec-fetch-site': 'cross-site' }, 'REQUEST_ORIGIN_REFUSED'],
  ['sem cf-connecting-ip', { 'cf-connecting-ip': undefined }, 'REQUEST_MALFORMED'],
]
for (const [name, headers, code] of REFUSED) {
  test(`entrada: recusa a escrita ${name} antes do handler`, async () => {
    let handled = false
    const app = await start(
      { method: 'PUT', url: '/api/entry', config: { session: 'none', clientAddress: true } },
      () => {
        handled = true
      },
    )
    const sent = Object.entries({ ...WRITE.headers, ...headers }).filter(([, value]) => value)
    const response = await app.inject({ ...WRITE, headers: Object.fromEntries(sent) })
    assert.equal(response.json().code, code)
    assert.equal(handled, false)
  })
}

const READS_BY_SITE: [string, 'public' | 'session' | 'page', string, number | string][] = [
  ['pública', 'public', 'cross-site', 'REQUEST_ORIGIN_REFUSED'],
  ['pública', 'public', 'same-site', 'REQUEST_ORIGIN_REFUSED'],
  ['com sessão', 'session', 'cross-site', 'REQUEST_ORIGIN_REFUSED'],
  ['pública', 'public', 'same-origin', 200],
  ['pública', 'public', 'none', 200],
  ['a página, aberta de um link noutro site,', 'page', 'cross-site', 200],
]
for (const [name, access, site, expected] of READS_BY_SITE) {
  test(`Fetch Metadata: uma leitura ${name} com Sec-Fetch-Site ${site}: ${expected}`, async () => {
    let handled = false
    const url = access === 'page' ? '/login' : '/api/read'
    const config: FastifyContextConfig = { session: access === 'session' ? 'required' : 'none' }
    const app = await start(
      { method: 'GET', url, config },
      () => (handled = true),
      access === 'page',
    )
    const response = await app.inject({ method: 'GET', url, headers: { 'sec-fetch-site': site } })
    if (typeof expected === 'number') {
      assert.equal(response.statusCode, expected)
    } else {
      assert.equal(response.json().code, expected)
      assert.equal(handled, false)
    }
  })
}

import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { defineOperation, getHealth, listSavedQueries, Person, runLakeCopy } from '@conexus/hub-api'
import { z } from 'zod'
import { serveMember } from '../hub/identity/public.ts'
import { answer, answerAs, CONNECTION_TIMEOUT_MS, createServer, serve } from './http.ts'
import {
  TEST_ORIGIN,
  takeUndeclared,
  testConfig,
  unreachableDatabase,
  unreachableDatabaseUrl,
} from './test-database.ts'

const PERSON = Person.parse({ id: 'person-1', name: 'Ana Lima', email: 'ana@example.test' })

const echo = defineOperation({
  id: 'echoNote',
  summary: 'Answers the note it was sent.',
  method: 'PUT',
  path: '/api/notes/current',
  bodyLimit: 64,
  input: { body: z.object({ note: z.string().max(8) }) },
  success: { status: 200, body: z.object({ note: z.string() }) },
  failures: [],
})

const forget = defineOperation({
  id: 'deleteNote',
  summary: 'Forgets the note.',
  method: 'DELETE',
  path: '/api/notes/current',
  bodyLimit: 64,
  success: { status: 204 },
  failures: [],
})

async function hub() {
  const app = await createServer(testConfig(await unreachableDatabaseUrl()), {
    webRoot: tmpdir(),
    readSession: async () => ({
      kind: 'SIGNED_IN',
      person: PERSON,
      sessionToken: 'token',
      setCookie: [],
    }),
  })
  serve(app, echo, ({ body }) => answer({ note: body.note }, ['a=1; Path=/', 'b=2; Path=/']))
  serve(app, forget, () => answer(undefined, ['a=; Max-Age=0; Path=/']))
  await app.ready()
  return app
}

const UNTYPED = { origin: TEST_ORIGIN, 'cf-connecting-ip': '203.0.113.7' }
const HEADERS = { ...UNTYPED, 'content-type': 'application/json' }

test('o corpo lido pelo esquema da operação volta, com cada cookie no seu cabeçalho', async () => {
  const app = await hub()
  const response = await app.inject({
    method: 'PUT',
    url: '/api/notes/current',
    headers: HEADERS,
    payload: '{"note":"oi"}',
  })
  assert.equal(response.statusCode, 200)
  assert.equal(response.body, '{"note":"oi"}')
  assert.deepEqual(response.headers['set-cookie'], ['a=1; Path=/', 'b=2; Path=/'])
})

test('um socket calado não cai antes dos 100 s com que a borda da Cloudflare corta uma resposta', async () => {
  const app = await hub()
  assert.ok(CONNECTION_TIMEOUT_MS > 100_000)
  assert.equal(app.server.timeout, CONNECTION_TIMEOUT_MS)
})

test('um 204 sai sem corpo', async () => {
  const app = await hub()
  const response = await app.inject({
    method: 'DELETE',
    url: '/api/notes/current',
    headers: { origin: TEST_ORIGIN },
  })
  assert.equal(response.statusCode, 204)
  assert.equal(response.body, '')
  assert.deepEqual(response.headers['set-cookie'], ['a=; Max-Age=0; Path=/'])
})

const REFUSALS: [string, string, number, string][] = [
  ['JSON inválido', '{"note":', 400, 'REQUEST_MALFORMED'],
  ['corpo fora do esquema', '{"note":"longo demais"}', 400, 'REQUEST_MALFORMED'],
  ['corpo acima do limite', JSON.stringify({ note: 'x'.repeat(100) }), 413, 'REQUEST_TOO_LARGE'],
]
for (const [name, payload, status, code] of REFUSALS) {
  test(`${name}: ${status} ${code}`, async () => {
    const app = await hub()
    const response = await app.inject({
      method: 'PUT',
      url: '/api/notes/current',
      headers: HEADERS,
      payload,
    })
    assert.equal(response.statusCode, status)
    assert.equal(response.json().code, code)
    assert.match(String(response.headers['content-type']), /^application\/problem\+json/)
  })
}

const MEDIA: [string, string | undefined, string][] = [
  ['formulário', 'application/x-www-form-urlencoded', 'note=oi'],
  ['multipart', 'multipart/form-data; boundary=x', '--x--'],
  ['text/plain', 'text/plain', '{"note":"oi"}'],
  ['corpo sem tipo', undefined, '{"note":"oi"}'],
]
for (const [name, type, payload] of MEDIA) {
  test(`mídia da própria página, ${name}: 415 REQUEST_MEDIA_TYPE_REFUSED antes do handler`, async () => {
    const app = await hub()
    const response = await app.inject({
      method: 'PUT',
      url: '/api/notes/current',
      headers: type === undefined ? UNTYPED : { ...UNTYPED, 'content-type': type },
      payload,
    })
    assert.equal(response.statusCode, 415)
    assert.match(String(response.headers['content-type']), /^application\/problem\+json/)
    assert.equal(response.json().title, 'O Conexus não aceita pedidos nesse formato.')
  })
}

test('instalação: o manifesto e os ícones saem sem sessão, com o tipo certo; HEAD também', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-web-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>')
  const files = {
    'manifest.webmanifest': 'application/manifest+json',
    'icon-192.png': 'image/png',
    'icon-512.png': 'image/png',
    'icon-maskable-512.png': 'image/png',
    'apple-touch-icon.png': 'image/png',
  }
  for (const name of Object.keys(files)) writeFileSync(join(dir, name), name)
  const app = await createServer(testConfig(await unreachableDatabaseUrl()), {
    webRoot: dir,
    readSession: async () => ({ kind: 'SIGNED_OUT' }),
  })
  t.after(() => app.close())
  for (const [name, type] of Object.entries(files)) {
    for (const method of ['GET', 'HEAD'] as const) {
      const response = await app.inject({ method, url: `/${name}` })
      assert.equal(response.statusCode, 200, `${method} ${name}`)
      assert.ok(String(response.headers['content-type']).startsWith(type), name)
      assert.match(String(response.headers['content-security-policy']), /manifest-src 'self'/)
    }
    assert.equal((await app.inject({ url: `/${name}` })).body, name)
  }
})

test('endereço sem rota: fora de /api/ e /assets/, a página das telas com 200; nelas e na escrita, o JSON de 404', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'conexus-web-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>x</title>')
  const app = await createServer(testConfig(await unreachableDatabaseUrl()), {
    webRoot: dir,
    readSession: async () => ({ kind: 'SIGNED_OUT' }),
  })
  t.after(() => app.close())
  for (const url of [
    '/',
    '/companies/abc/data/treated/pedidos.2026',
    '/set-password?redirect=%2Finvitations%2Fabc#token=t',
    '/endereco-que-nao-existe',
  ]) {
    for (const method of ['GET', 'HEAD'] as const) {
      const page = await app.inject({ method, url })
      assert.equal(page.statusCode, 200, `${method} ${url}`)
      assert.match(String(page.headers['content-type']), /^text\/html/, `${method} ${url}`)
    }
    assert.equal((await app.inject({ url })).body, '<!doctype html><title>x</title>', url)
  }
  for (const url of ['/api/nao-existe', '/api', '/api?x=1', '/assets/nao-existe.js']) {
    const api = await app.inject({ method: 'GET', url })
    assert.equal(api.statusCode, 404, url)
    assert.equal(Object(api.json()).code, 'NOT_FOUND', url)
  }
  const write = await app.inject({ method: 'POST', url: '/endereco-que-nao-existe', payload: '{' })
  assert.equal(write.statusCode, 404)
  assert.equal(Object(write.json()).code, 'NOT_FOUND')
})

test('resposta: o valor literal { body, setCookie } é a resposta, igual em tempo de compilação e de execução', async (t) => {
  const app = await createServer(testConfig(await unreachableDatabaseUrl()), {
    webRoot: tmpdir(),
    readSession: async () => ({ kind: 'SIGNED_OUT' }),
  })
  t.after(() => app.close())
  serve(app, echo, ({ body }) => ({ body: { note: body.note }, setCookie: ['review=1; Path=/'] }))
  const response = await app.inject({
    method: 'PUT',
    url: echo.path,
    headers: HEADERS,
    payload: '{"note":"ok"}',
  })
  assert.equal(response.statusCode, 200)
  assert.equal(response.body, '{"note":"ok"}')
  assert.deepEqual([response.headers['set-cookie']].flat(), ['review=1; Path=/'])
})

test('a porta de teste registra o código de falha que a operação não declara, e o arquivo falha', async (t) => {
  const database = await unreachableDatabase(t)
  const app = await createServer(testConfig(await unreachableDatabaseUrl()), {
    webRoot: tmpdir(),
    readSession: async () => ({ kind: 'SIGNED_OUT' }),
  })
  t.after(() => app.close())
  for (const [path, failures] of [
    ['/api/notes/declared', ['DATABASE_UNAVAILABLE']],
    ['/api/notes/undeclared', []],
  ] as const) {
    const read = defineOperation({
      id: 'readNote',
      summary: 'Reads a note from the database.',
      method: 'GET',
      path,
      bodyLimit: 64,
      success: { status: 204 },
      failures,
    })
    serve(app, read, () => database.installation(async () => answer(undefined)))
  }
  const declared = await app.inject({ method: 'GET', url: '/api/notes/declared' })
  assert.deepEqual([declared.statusCode, declared.json().code], [503, 'DATABASE_UNAVAILABLE'])
  assert.deepEqual(takeUndeclared(), [])
  const undeclared = await app.inject({ method: 'GET', url: '/api/notes/undeclared' })
  assert.equal(undeclared.statusCode, 503)
  assert.deepEqual(takeUndeclared(), ['GET /api/notes/undeclared DATABASE_UNAVAILABLE'])
})

// Never called: it exists so `npm run typecheck` fails if a bare body becomes a valid answer (T9).
export function bareBodyIsNotAnAnswer(app: Parameters<typeof serve>[0]): void {
  // @ts-expect-error: a handler gives back answer(body), never the body alone (code C22).
  serve(app, echo, ({ body }) => ({ note: body.note }))
}

test('cabeçalhos: o Hub emoldura só os apps, na Prévia, e nada emoldura o Hub', async (t) => {
  const app = await hub()
  t.after(() => app.close())
  for (const url of ['/api/health', '/api/nope', '/nope', '/apps/open']) {
    const { headers } = await app.inject({ method: 'GET', url })
    const policy = String(headers['content-security-policy']).split(';')
    assert.ok(policy.includes("frame-src 'self' https://*.apps.example.test"), url)
    assert.ok(policy.includes("frame-ancestors 'none'"), url)
    assert.equal(headers['x-frame-options'], 'DENY')
  }
})

test('o CSP da página: as miniaturas do compositor vêm de data:, e nada mais muda', async (t) => {
  const app = await hub()
  t.after(() => app.close())
  const { headers } = await app.inject({ method: 'GET', url: '/nope' })
  assert.deepEqual(String(headers['content-security-policy']).split(';'), [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "manifest-src 'self'",
    "connect-src 'self'",
    "frame-src 'self' https://*.apps.example.test",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ])
})

test('answerAs só responde um status que a operação declara', () => {
  assert.equal(answerAs(runLakeCopy, 200, { already: true }).status, 200)
  assert.throws(() => answerAs(runLakeCopy, 201, { already: true }), /does not declare a 201/)
  assert.throws(() => answerAs(getHealth, 202, {}), /does not declare a 202/)
})

test('a porta: resposta dada sem admissão é 500, sem o corpo que o handler devolveu', async () => {
  function neverAsked(): never {
    throw new Error('the handler never opens the door')
  }
  let reached = false
  const app = await createServer(testConfig(await unreachableDatabaseUrl()), {
    webRoot: tmpdir(),
    readSession: async () => ({
      kind: 'SIGNED_IN',
      person: PERSON,
      sessionToken: 'token',
      setCookie: [],
    }),
    routes: (api) =>
      serveMember(
        api,
        { commandAs: neverAsked, readAs: neverAsked },
        listSavedQueries,
        async () => {
          reached = true
          return answer({ queries: [] })
        },
      ),
  })
  await app.ready()
  const response = await app.inject({
    method: 'GET',
    url: `/api/companies/${'a'.repeat(32)}/data/saved-queries`,
  })
  assert.equal(reached, true)
  assert.equal(response.statusCode, 500, response.body)
  assert.equal(Object(response.json()).code, 'INTERNAL_UNEXPECTED')
  assert.equal(Object(response.json()).queries, undefined)
})

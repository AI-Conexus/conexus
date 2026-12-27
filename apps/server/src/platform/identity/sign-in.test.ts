import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { InjectOptions } from 'fastify'
import { TEST_ORIGIN, WRITE_HEADERS } from '../../testing/test-database.ts'
import {
  ANA_ACCOUNT,
  hubWithAna,
  PASSWORD,
  problem,
  read,
  refusal,
  SESSION_COOKIE,
  SIGN_IN,
  SIGN_OUT,
  signedAs,
  signedIn,
  signIn,
} from '../../testing/test-hub.ts'

const LIBRARY_REFUSAL = { code: 'INVALID_EMAIL_OR_PASSWORD', message: 'Invalid email or password' }

test('entrar: 200 com a pessoa e sem token no corpo, um só cookie, __Host-, Secure, HttpOnly, SameSite=Lax, sem Domain', async (t) => {
  const hub = await hubWithAna(t)
  const response = await signIn(hub, { email: ANA_ACCOUNT.email, password: PASSWORD })
  assert.equal(response.statusCode, 200)
  const { user, token } = response.json()
  assert.deepEqual([user.id, user.name, user.email], Object.values(ANA_ACCOUNT))
  assert.equal(token, undefined)
  const cookies = [response.headers['set-cookie']].flat()
  assert.equal(cookies.length, 1)
  assert.match(String(cookies[0]), SESSION_COOKIE)
})

test('recusa: e-mail desconhecido e senha errada dão o mesmo 401 da biblioteca, sem cookie', async (t) => {
  const hub = await hubWithAna(t)
  const unknown = await signIn(hub, { email: 'ninguem@example.test', password: PASSWORD })
  const wrong = await signIn(hub, { email: ANA_ACCOUNT.email, password: 'senha-errada' })
  assert.equal(unknown.statusCode, 401)
  assert.equal(wrong.statusCode, 401)
  assert.deepEqual(unknown.json(), LIBRARY_REFUSAL)
  assert.deepEqual(wrong.json(), LIBRARY_REFUSAL)
  assert.deepEqual([unknown.headers['set-cookie']].flat().filter(Boolean), [])
})

test('limite: a 11ª tentativa em 60 s é 429 mesmo com a senha certa; outro endereço entra; depois de 60 s o primeiro entra', async (t) => {
  const hub = await hubWithAna(t)
  for (let attempt = 1; attempt <= 10; attempt++) {
    const response = await signIn(hub, { email: ANA_ACCOUNT.email, password: 'senha-errada' })
    assert.equal(response.statusCode, 401, `tentativa ${attempt}`)
  }
  const right = { email: ANA_ACCOUNT.email, password: PASSWORD }
  const eleventh = await signIn(hub, right)
  assert.equal(eleventh.statusCode, 429)
  assert.equal(eleventh.json().code, undefined)
  assert.deepEqual([eleventh.headers['set-cookie']].flat().filter(Boolean), [])
  assert.equal((await signIn(hub, right, { 'cf-connecting-ip': '198.51.100.9' })).statusCode, 200)
  await hub.test.asOwner('update auth.rate_limit set last_request = last_request - 61000')
  assert.equal((await signIn(hub, right)).statusCode, 200)
})

const ORIGIN_REFUSALS: [string, Record<string, string | null>][] = [
  ['sem Origin', { origin: null }],
  ['com Origin de outro site', { origin: 'https://other.example.test' }],
  ['com Sec-Fetch-Site cross-site', { 'sec-fetch-site': 'cross-site' }],
]
for (const [name, headers] of ORIGIN_REFUSALS) {
  test(`origem: ${name}, 403 REQUEST_ORIGIN_REFUSED ao entrar e ao sair, antes do corpo`, async (t) => {
    const hub = await hubWithAna(t)
    const cookie = await signedIn(hub)
    function sent(base: Record<string, string>): Record<string, string> {
      const merged: [string, string | null][] = Object.entries({ ...base, ...headers })
      const kept: [string, string][] = []
      for (const [name, value] of merged) if (value !== null) kept.push([name, value])
      return Object.fromEntries(kept)
    }
    const expected = refusal(
      'REQUEST_ORIGIN_REFUSED',
      403,
      'O Conexus recusou um pedido que não veio das suas páginas.',
    )
    for (const url of [SIGN_IN, SIGN_OUT]) {
      const response = await hub.app.inject({
        method: 'POST',
        url,
        headers: sent({ ...WRITE_HEADERS, cookie }),
        payload: '{not json',
      })
      assert.equal(response.statusCode, 403, url)
      assert.deepEqual(problem(response), expected, url)
    }
    assert.notEqual(signedAs(await read(hub, cookie)), undefined)
  })
}

const MEDIA: [string, string, string, number, string][] = [
  ['formulário', 'application/x-www-form-urlencoded', 'email=a', 415, 'REQUEST_MEDIA_TYPE_REFUSED'],
  ['multipart', 'multipart/form-data; boundary=x', '--x--', 415, 'REQUEST_MEDIA_TYPE_REFUSED'],
  ['text/plain', 'text/plain', '{}', 415, 'REQUEST_MEDIA_TYPE_REFUSED'],
  ['JSON inválido', 'application/json', '{"email":', 400, 'REQUEST_MALFORMED'],
]
for (const [name, type, payload, status, code] of MEDIA) {
  test(`mídia: ${name}, ${status} ${code} ao entrar e ao sair`, async (t) => {
    const hub = await hubWithAna(t)
    const cookie = await signedIn(hub)
    for (const url of [SIGN_IN, SIGN_OUT]) {
      const response = await hub.app.inject({
        method: 'POST',
        url,
        headers: { ...WRITE_HEADERS, cookie, 'content-type': type },
        payload,
      } satisfies InjectOptions)
      assert.equal(response.statusCode, status, url)
      assert.equal(problem(response).code, code, url)
    }
  })
}

test('endereço: entrar sem cf-connecting-ip, 400 REQUEST_MALFORMED', async (t) => {
  const hub = await hubWithAna(t)
  const response = await hub.app.inject({
    method: 'POST',
    url: SIGN_IN,
    headers: { origin: TEST_ORIGIN, 'content-type': 'application/json' },
    payload: JSON.stringify({ email: ANA_ACCOUNT.email, password: PASSWORD }),
  })
  assert.equal(response.statusCode, 400)
  assert.deepEqual(
    problem(response),
    refusal('REQUEST_MALFORMED', 400, 'O Conexus não entendeu o pedido.'),
  )
})

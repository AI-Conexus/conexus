// The login doubles hold a connector to the login it declares: no PKCE means none on the page or in the exchange, Basic means the keys only in the header.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Held } from '@conexus/connector-sdk/testing'
import { authorizePage, exchangeCode, tokenRoute } from '@conexus/connector-sdk/testing'
import { basicOf } from './oauth.ts'

const APP = { clientId: 'app-inventado', clientSecret: 'segredo-inventado' }
const REDIRECT = 'https://hub.exemplo.test/integrations/return'

function flowOf() {
  return {
    app: APP,
    redirectUri: REDIRECT,
    pkce: 'NONE' as const,
    clientAuth: 'BASIC' as const,
    codes: new Map<string, Held<object>>(),
    count: { issued: 0 },
  }
}

function page(flow: ReturnType<typeof flowOf>, extra: Record<string, string> = {}) {
  const url = new URL('https://login.exemplo.test/oauth/authorize')
  const params = {
    response_type: 'code',
    client_id: APP.clientId,
    redirect_uri: REDIRECT,
    state: 's',
  }
  for (const [name, value] of Object.entries({ ...params, ...extra }))
    url.searchParams.set(name, value)
  return authorizePage(flow, url, {
    prefix: 'cd',
    invalid: () => new Response(null, { status: 400 }),
    refuses: () => false,
    extra: () => ({}),
  })
}

test('with no PKCE, a page that carries a challenge is refused, and one without it gives a code', () => {
  assert.equal(page(flowOf(), { code_challenge: 'c', code_challenge_method: 'S256' }).status, 400)
  assert.equal(page(flowOf()).status, 302)
})

test('with no PKCE, an exchange that carries a verifier is refused', () => {
  const flow = flowOf()
  const code = new URL(page(flow).headers.get('location') ?? '').searchParams.get('code') ?? ''
  const form = new URLSearchParams({ code, redirect_uri: REDIRECT, code_verifier: 'v' })
  const answered = exchangeCode(flow, form, {
    invalid: () => new Response(null, { status: 400 }),
    issue: () => new Response(null, { status: 200 }),
  })
  assert.equal(answered.status, 400)
})

test('with Basic, the keys in the form beside the header are refused', async () => {
  async function sent(form: Record<string, string>) {
    const request = new Request('https://login.exemplo.test/oauth/token', {
      method: 'POST',
      headers: { authorization: basicOf(APP) },
      body: new URLSearchParams({ grant_type: 'refresh_token', ...form }),
    })
    const answered = await tokenRoute(
      flowOf(),
      request,
      (_, status) => new Response(null, { status }),
      {
        exchange: () => new Response(null, { status: 200 }),
        renew: async () => new Response(null, { status: 200 }),
      },
    )
    return answered.status
  }
  assert.equal(await sent({}), 200)
  assert.equal(await sent({ client_id: APP.clientId, client_secret: APP.clientSecret }), 401)
})

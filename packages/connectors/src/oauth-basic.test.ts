// A login whose app keys go only in `Authorization: Basic` and whose provider documents no PKCE (Conta Azul's `changecode` and `requestingcode` pages).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  authorizeUrl,
  codeRequest,
  oauth2Code,
  refreshRequest,
  rfc6749Answer,
  toRequest,
} from '@conexus/connector-sdk'
import { mercadoLivre } from './mercado-livre/definition.ts'

const APP = { clientId: 'invented-client', clientSecret: 'invented-secret-0001' }
const AUTHORIZE = {
  clientId: APP.clientId,
  redirectUri: 'https://hub.exemplo.test/integrations/return',
  state: 'company.sign-in',
  challenge: 'challenge-value',
}

/** A provider that takes the app's keys only in `Authorization: Basic` and documents no PKCE. */
const basicNoPkce = oauth2Code({
  credentialClass: 'EXCLUSIVE',
  app: { from: 'installation' },
  authorize: { url: 'https://login.exemplo.test/oauth/authorize', pkce: 'NONE', params: {} },
  token: { path: '/oauth/token', clientAuth: 'BASIC' },
  answer: rfc6749Answer,
  refusals: { grant: ['invalid_grant'], app: [] },
})

/** A connector on the invented login: only its origin and login matter to `toRequest`. */
const connector = {
  ...mercadoLivre,
  origin: 'https://api.exemplo.test' as const,
  auth: basicNoPkce,
}

describe('o login com o segredo em Basic e sem PKCE', () => {
  it('a página não leva desafio nem método', () => {
    const url = authorizeUrl(basicNoPkce, AUTHORIZE)
    assert.ok(!url.searchParams.has('code_challenge'))
    assert.ok(!url.searchParams.has('code_challenge_method'))
    assert.equal(url.searchParams.get('state'), AUTHORIZE.state)
  })

  it('a troca e a renovação mandam o segredo só em Authorization: Basic, nunca no formulário nem na URL', async () => {
    const exchange = codeRequest(basicNoPkce, APP, {
      code: 'the-code',
      redirectUri: AUTHORIZE.redirectUri,
      verifier: 'the-verifier',
    })
    const renewal = refreshRequest(basicNoPkce, APP, 'refresh-1')
    const basic = `Basic ${Buffer.from(`${APP.clientId}:${APP.clientSecret}`).toString('base64')}`
    for (const request of [exchange, renewal]) {
      const sent = toRequest(connector, request, null)
      assert.equal(sent.headers.get('authorization'), basic)
      assert.ok(!sent.url.includes(APP.clientSecret))
      const form = await sent.text()
      assert.ok(!form.includes(APP.clientSecret))
      assert.ok(!form.includes('client_id'))
    }
    assert.deepEqual(Object.fromEntries(exchange.form), {
      grant_type: 'authorization_code',
      code: 'the-code',
      redirect_uri: AUTHORIZE.redirectUri,
    })
    assert.deepEqual(Object.fromEntries(renewal.form), {
      grant_type: 'refresh_token',
      refresh_token: 'refresh-1',
    })
  })
})

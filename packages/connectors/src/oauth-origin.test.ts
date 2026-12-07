import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  codeRequest,
  oauth2Code,
  refreshRequest,
  requestOf,
  toRequest,
} from '@conexus/connector-sdk'
import { z } from 'zod'
import { googleAgenda } from './google-agenda/definition.ts'

const { auth } = googleAgenda
const APP = { clientId: 'invented-client', clientSecret: 'invented-secret-0001' }
const renewal = refreshRequest(auth, APP, 'refresh-1')
const exchange = codeRequest(auth, APP, {
  code: 'the-code',
  redirectUri: 'https://hub.exemplo.test/integrations/return',
  verifier: 'the-verifier',
})

describe('o token em outra origem', () => {
  it('a troca e a renovação vão à origem do token, e a leitura à da API', () => {
    for (const request of [exchange, renewal])
      assert.equal(
        toRequest(googleAgenda, request, null).url,
        'https://oauth2.googleapis.com/token',
      )
    const read = requestOf(googleAgenda.check, { maxResults: 1 }, { ref: null }, new Date())
    assert.equal(new URL(toRequest(googleAgenda, read, 'a').url).origin, googleAgenda.origin)
  })

  it('a origem de um dublê vale também para o token', () => {
    const sent = toRequest(googleAgenda, renewal, null, 'http://127.0.0.1:4010')
    assert.equal(sent.url, 'http://127.0.0.1:4010/token')
  })

  it('um bearer nunca vai à origem do token', () => {
    assert.throws(() => toRequest(googleAgenda, renewal, 'access-1'), /bearer/)
  })

  it('só uma origem https sem caminho é aceita', () => {
    /** An address the types would refuse, to meet the check at run time. */
    const Unchecked = z.custom<`https://${string}`>()
    for (const origin of [
      'http://token.exemplo.test',
      'https://token.exemplo.test/',
      'https://token.exemplo.test/oauth',
      'https://user@token.exemplo.test',
      'https://',
    ])
      assert.throws(
        () => oauth2Code({ ...auth, token: { path: '/token', origin: Unchecked.parse(origin) } }),
        /token origin/,
        origin,
      )
  })
})

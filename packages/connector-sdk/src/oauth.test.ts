import assert from 'node:assert/strict'
import { test } from 'node:test'
import { keyRequest, oauth2Code } from '@conexus/connector-sdk'
import { cofre } from '@conexus/connector-sdk/testing'

const APP = { clientId: 'app-1', clientSecret: 'secret-1' }

function cofreAuth() {
  const { auth } = cofre
  assert.ok(auth.kind === 'oauth2_code' && auth.longLived !== undefined)
  return { ...auth, longLived: auth.longLived }
}

test('a key call fills the app, its secret and the access key, and nothing else', () => {
  const call = { path: '/k' as const, query: { a: '{app}', s: '{secret}', k: '{key}', g: 'trade' } }
  assert.deepEqual(keyRequest(call, APP, 'key-1'), {
    method: 'GET',
    path: '/k',
    query: { a: 'app-1', s: 'secret-1', k: 'key-1', g: 'trade' },
    body: undefined,
  })
})

test('a key call that does not send the key is refused', () => {
  const { exchange, renew } = cofreAuth().longLived
  const dumb = { ...renew, query: { grant_type: 'renovar' } }
  assert.throws(
    () => oauth2Code({ ...cofreAuth(), longLived: { exchange, renew: dumb } }),
    /must send the \{key\}/,
  )
})

test('a long key is never shareable', () => {
  assert.throws(
    () => oauth2Code({ ...cofreAuth(), credentialClass: 'SHAREABLE' }),
    /not shareable/,
  )
})

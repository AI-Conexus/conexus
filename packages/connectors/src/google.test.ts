import assert from 'node:assert/strict'
import { test } from 'node:test'
import { authorizeUrl } from '@conexus/connector-sdk'
import { googleLogin } from './google.ts'

test('o login do Google pede a chave de renovação e o consentimento de novo', () => {
  const auth = googleLogin({ scopes: ['https://example.com/scope'], credentialClass: 'EXCLUSIVE' })
  const url = authorizeUrl(auth, {
    clientId: 'client-invented',
    redirectUri: 'http://localhost/return',
    state: 'state-invented',
    challenge: 'challenge-invented',
  })
  assert.equal(url.searchParams.get('access_type'), 'offline')
  assert.equal(url.searchParams.get('prompt'), 'consent')
  assert.equal(url.searchParams.get('scope'), 'openid email https://example.com/scope')
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
  assert.equal(url.searchParams.has('include_granted_scopes'), false)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isLocalOrigin, PublicOrigin } from './config-origin.ts'

test('origem: a origem local é http e localhost, nada mais', () => {
  assert.equal(isLocalOrigin('http://localhost:4000'), true)
  for (const origin of ['http://localhost.example.test', 'http://[::1]:4000', 'ftp://localhost']) {
    assert.equal(isLocalOrigin(origin), false)
  }
})

test('origem: a origem pública aceita https e http só para localhost', () => {
  for (const origin of ['https://hub.example.test', 'http://localhost:4000']) {
    assert.equal(PublicOrigin.safeParse(origin).success, true, origin)
  }
  for (const origin of [
    'http://hub.example.test',
    'http://127.0.0.1:4000',
    'http://localhost:4000/',
    'https://hub.example.test/',
  ]) {
    assert.equal(PublicOrigin.safeParse(origin).success, false, origin)
  }
})

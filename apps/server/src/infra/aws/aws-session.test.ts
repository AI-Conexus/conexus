import assert from 'node:assert/strict'
import { test } from 'node:test'
import { READ_DEADLINES } from './aws-session.ts'

// The route's test runs on shorter times, so the values production waits are held here.
test('a consulta do lake tem 5 s sem tela esperando e 30 s no Explorer; as primeiras linhas, 10 s', () => {
  assert.deepEqual(READ_DEADLINES.callMs, {
    NONE: { TABLE: 10_000, QUERY: 5_000 },
    EXPLORER: { TABLE: 10_000, QUERY: 30_000 },
  })
})

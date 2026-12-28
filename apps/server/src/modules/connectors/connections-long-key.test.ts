import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { KEY_LIFE_SECONDS } from '@conexus/connectors/testing'
import { testOf } from './test-connections.ts'
import type { CofreOn } from './test-long-key.ts'
import { cofreOn, linkCofre, sealedAt } from './test-long-key.ts'

// The kit's invented system with no refresh token (card #2586): the code's key is short, the long one renews itself.

const DAY_MS = 24 * 60 * 60 * 1000

async function tested(on: CofreOn, id: string) {
  return Object((await testOf(on.hub, on.ana, on.base, id)).json())
}

async function rows(on: CofreOn) {
  return on.hub.test.asOwner('select state, revision, refresh_until from connectors.connection')
}

/** A connection whose key is a day old: due for renewal and still alive. */
async function due(t: TestContext) {
  const on = await cofreOn(t)
  const id = String((await linkCofre(on)).connection.id)
  await sealedAt(on, id, { renewAt: Date.now() - 1, expiresAt: Date.now() + 30 * DAY_MS })
  return { on, id }
}

test('a sign-in keeps the long key, and a young key is not renewed', async (t) => {
  const on = await cofreOn(t)
  const linked = await linkCofre(on)
  assert.equal(linked.result, 'LINKED')
  assert.equal(on.fake.keys().short.length, 1)
  assert.equal(on.fake.keys().long.length, 1)
  assert.equal((await tested(on, linked.connection.id)).result, 'WORKING')
  assert.equal(on.fake.keys().renewals, 0)
  assert.ok(KEY_LIFE_SECONDS * 1000 > DAY_MS)
})

test('a refused exchange links nothing', async (t) => {
  const on = await cofreOn(t)
  on.fake.switches.exchange = 'refused'
  const answered = await linkCofre(on)
  assert.deepEqual([answered.result, answered.native.code], ['REFUSED', 'invalid_grant'])
  assert.deepEqual(await rows(on), [])
})

test('a key a day old renews itself once for two callers', async (t) => {
  const { on, id } = await due(t)
  const both = await Promise.all([tested(on, id), tested(on, id)])
  assert.deepEqual(
    both.map((one) => one.result),
    ['WORKING', 'WORKING'],
  )
  assert.equal(on.fake.keys().renewals, 1)
  assert.deepEqual(await rows(on), [{ state: 'ACTIVE', revision: 1, refresh_until: null }])
  assert.equal((await tested(on, id)).result, 'WORKING')
  assert.equal(on.fake.keys().renewals, 1)
})

test('a renewal that fails while the key lives keeps it working', async (t) => {
  const { on, id } = await due(t)
  on.fake.switches.renew = 'down'
  assert.equal((await tested(on, id)).result, 'WORKING')
  assert.deepEqual(await rows(on), [{ state: 'ACTIVE', revision: 0, refresh_until: null }])
})

test('a refused renewal asks to connect again', async (t) => {
  const { on, id } = await due(t)
  on.fake.switches.renew = 'refused'
  assert.equal((await tested(on, id)).result, 'AUTH_REFUSED')
  assert.deepEqual(await rows(on), [{ state: 'NEEDS_REAUTH', revision: 0, refresh_until: null }])
})

async function pastItsLife(t: TestContext) {
  const on = await cofreOn(t)
  const id = String((await linkCofre(on)).connection.id)
  await sealedAt(on, id, { renewAt: Date.now() - DAY_MS, expiresAt: Date.now() - 1 })
  return { on, id }
}

test('a key past its life asks to connect again, however the provider words it', async (t) => {
  const { on, id } = await pastItsLife(t)
  on.fake.switches.renew = 'object-error'
  const answered = await tested(on, id)
  assert.deepEqual([answered.result, answered.native.status], ['AUTH_REFUSED', 400])
  assert.equal(answered.connection.state, 'NEEDS_REAUTH')
})

test('a provider out of reach says nothing about a key past its life', async (t) => {
  const { on, id } = await pastItsLife(t)
  on.fake.switches.renew = 'down'
  assert.equal((await tested(on, id)).result, 'UNREACHABLE')
  assert.deepEqual(await rows(on), [{ state: 'NEW', revision: 0, refresh_until: null }])
})

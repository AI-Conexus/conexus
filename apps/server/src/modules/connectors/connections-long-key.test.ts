import assert from 'node:assert/strict'
import { type TestContext, test } from 'node:test'
import { cofre, KEY_LIFE_SECONDS } from '@conexus/connectors/testing'
import { ConnectionId } from '@conexus/contracts'
import { isOAuth } from './apps.ts'
import { cofreOn, completeOf, consentAt, startOf, testOf } from './test-connections.ts'
import { sealTokens } from './tokens.ts'

// The kit's invented system with no refresh token (card #2586): the code's key is short, the long one renews itself.

type Linked = Awaited<ReturnType<typeof cofreOn>>

const DAY_MS = 24 * 60 * 60 * 1000

async function link(on: Linked) {
  const body = { connector: 'cofre', name: 'Cofre da Ana' }
  const started = await startOf(on.hub, on.ana, on.companyId, body)
  const back = await consentAt(Object(started.json()).url)
  const done = await completeOf(on.hub, on.ana, on.companyId, back.signInId, { code: back.code })
  return Object(done.json())
}

async function tested(on: Linked, id: string) {
  return Object((await testOf(on.hub, on.ana, on.base, id)).json())
}

async function rows(on: Linked) {
  return on.hub.test.asOwner('select state, revision, refresh_until from connectors.connection')
}

/** The connection's seal as if its long key had been kept at another time. */
async function sealedAt(on: Linked, id: string, times: { renewAt: number; expiresAt: number }) {
  const access = on.fake.keys().long.at(-1) ?? ''
  if (!isOAuth(cofre)) throw new Error('cofre is OAuth')
  const row = { id: ConnectionId.parse(id), companyId: on.companyId, connector: cofre }
  const sealed = sealTokens(on.hub.config, row, { access, ...times })
  await on.hub.test.asOwner(
    'update connectors.connection set sealed = $1, key_id = $2 where id = $3',
    [Buffer.from(sealed.blob), sealed.keyId, id],
  )
}

/** A connection whose key is a day old: due for renewal and still alive. */
async function due(t: TestContext) {
  const on = await cofreOn(t)
  const id = String((await link(on)).connection.id)
  await sealedAt(on, id, { renewAt: Date.now() - 1, expiresAt: Date.now() + 30 * DAY_MS })
  return { on, id }
}

test('a sign-in keeps the long key, and a young key is not renewed', async (t) => {
  const on = await cofreOn(t)
  const linked = await link(on)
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
  const answered = await link(on)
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

test('a key past its life asks to connect again, in the provider words', async (t) => {
  const on = await cofreOn(t)
  const id = String((await link(on)).connection.id)
  await sealedAt(on, id, { renewAt: Date.now() - DAY_MS, expiresAt: Date.now() - 1 })
  // Whatever the provider answers to a dead key, the Hub cannot renew it.
  on.fake.switches.renew = 'refused'
  const answered = await tested(on, id)
  assert.deepEqual([answered.result, answered.native.code], ['AUTH_REFUSED', 'invalid_grant'])
  assert.equal(answered.connection.state, 'NEEDS_REAUTH')
})

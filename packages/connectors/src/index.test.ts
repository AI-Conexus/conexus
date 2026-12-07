import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import type { PerProject } from './calls.ts'

const DOUBLE = /(?:fake[^/]*|tables-fixture|loopback|oauth-double)\.ts$/

test('importing the kit index loads no double or fixture', async () => {
  const loaded: string[] = []
  const hooks = registerHooks({
    load(url, context, nextLoad) {
      loaded.push(url)
      return nextLoad(url, context)
    },
  })
  try {
    await import('./index.ts')
  } finally {
    hooks.deregister()
  }
  assert.ok(loaded.length > 0, 'the hook saw the kit load')
  assert.deepEqual(
    loaded.filter((url) => DOUBLE.test(url)),
    [],
  )
})

test('the testing door carries the doubles', async () => {
  const testing = await import('./testing.ts')
  assert.equal(typeof testing.sankhyaFake, 'function')
})

test('the type an app reads says each connector’s perProject as its definition does', async () => {
  const { CONNECTORS } = await import('./index.ts')
  const declared: PerProject = {
    sankhya: 'one',
    'mercado-livre': 'many',
    hubspot: 'many',
    'google-agenda': 'many',
  }
  assert.deepEqual(
    Object.fromEntries(CONNECTORS.map(({ id, perProject }) => [id, perProject])),
    declared,
  )
})

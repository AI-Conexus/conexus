import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const loaded: string[] = []
const hooks = registerHooks({
  load(url, context, nextLoad) {
    loaded.push(url)
    return nextLoad(url, context)
  },
})
const { armazem } = await import('./test-connector.ts')
const { armazemFake } = await import('./test-connector-fake.ts')
const { cofre, cofreFake, runConformance } = await import('@conexus/connector-sdk/testing')
hooks.deregister()

test('um conector escrito só sobre o núcleo não carrega nenhum conector do catálogo', () => {
  assert.ok(
    loaded.some((url) => url.endsWith('/test-connector.ts')),
    'the hook saw the connector load',
  )
  assert.deepEqual(
    loaded.filter((url) => url.includes('/packages/connectors/')),
    [],
  )
})

runConformance(armazem, armazemFake())
runConformance(cofre, cofreFake({ redirectUri: 'https://hub.cofre.test/integrations/return' }))

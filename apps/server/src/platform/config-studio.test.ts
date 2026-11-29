import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readConfig } from './config.ts'
import { serveEnvironment, unreachableDatabaseUrl } from './test-database.ts'

function refusal(env: Record<string, string | undefined>, variables: string) {
  assert.throws(
    () => readConfig('serve', env),
    (error: unknown) => {
      assert.equal(Reflect.get(Object(error), 'code'), 'CONFIG_INVALID')
      assert.equal(
        Reflect.get(Object(Reflect.get(Object(error), 'details')), 'variables'),
        variables,
      )
      return true
    },
  )
}

const LOCAL = { HUB_PUBLIC_ORIGIN: 'http://localhost:4000', HUB_STUDIO_COMPANY: 'dev' }

test('estúdio: sem HUB_STUDIO a configuração não tem estúdio, mesmo com a origem local', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  assert.equal(readConfig('serve', env).studio, undefined)
  assert.equal(readConfig('serve', { ...env, ...LOCAL }).studio, undefined)
})

test('estúdio: HUB_STUDIO com a origem http://localhost liga o estúdio e nomeia a empresa', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  const config = readConfig('serve', { ...env, ...LOCAL, HUB_STUDIO: '1' })
  assert.deepEqual(config.studio, { company: 'dev' })
})

test('estúdio: HUB_STUDIO é recusado fora de http://localhost, e sem a empresa', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  refusal({ ...env, HUB_STUDIO_COMPANY: 'dev', HUB_STUDIO: '1' }, 'HUB_STUDIO')
  refusal(
    { ...env, ...LOCAL, HUB_STUDIO_COMPANY: undefined, HUB_STUDIO: '1' },
    'HUB_STUDIO_COMPANY',
  )
  refusal({ ...env, ...LOCAL, HUB_STUDIO: 'yes' }, 'HUB_STUDIO')
})

test('estúdio: a origem pública aceita http só para localhost, nunca para outro endereço', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  for (const origin of [
    'http://hub.example.test',
    'http://127.0.0.1:4000',
    'http://localhost:4000/',
  ]) {
    refusal({ ...env, HUB_PUBLIC_ORIGIN: origin }, 'HUB_PUBLIC_ORIGIN')
  }
  assert.equal(readConfig('serve', { ...env, ...LOCAL }).publicOrigin, 'http://localhost:4000')
})

test('estúdio: o Hub recusa MASTRA_DEV, com o estúdio ou sem ele', async (t) => {
  const env = serveEnvironment(t, await unreachableDatabaseUrl(), { port: 8080, edgePort: 8081 })
  refusal({ ...env, MASTRA_DEV: 'true' }, 'MASTRA_DEV')
  refusal({ ...env, ...LOCAL, HUB_STUDIO: '1', MASTRA_DEV: 'true' }, 'MASTRA_DEV')
})

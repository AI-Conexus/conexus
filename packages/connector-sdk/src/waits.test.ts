import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MAX_WAIT_MS, waitOf } from '@conexus/connector-sdk'

// An invented body in the shape Nango documents for a provider's wait (providers.yaml:16200-16204).
const DECLARED = { waits: { body: { path: 'error.message', pattern: 'Retry after (\\S+Z)' } } }
const NOW = Date.parse('2030-01-01T00:00:00Z')

function bodyAsking(at: string) {
  return { error: { code: 429, message: `Quota exceeded. Retry after ${at}` } }
}

test('a espera no corpo: o instante que o conector declara, menos o relógio', () => {
  const body = bodyAsking('2030-01-01T00:00:10Z')
  assert.deepEqual(waitOf(DECLARED, 429, new Headers(), body, NOW), { kind: 'WAIT', ms: 10_000 })
  assert.deepEqual(waitOf(DECLARED, 403, new Headers(), body, NOW), { kind: 'WAIT', ms: 10_000 })
  assert.deepEqual(waitOf({}, 429, new Headers(), body, NOW), { kind: 'NONE' }, 'sem waits')
  assert.deepEqual(
    waitOf(DECLARED, 400, new Headers(), body, NOW),
    { kind: 'NONE' },
    'outro status',
  )
  for (const other of [{ error: { message: 'Quota exceeded.' } }, { error: 'x' }, 'texto', null])
    assert.deepEqual(waitOf(DECLARED, 429, new Headers(), other, NOW), { kind: 'NONE' })
  const past = bodyAsking('2029-12-31T23:59:59Z')
  assert.deepEqual(waitOf(DECLARED, 429, new Headers(), past, NOW), { kind: 'NONE' }, 'já passou')
})

test('o cabeçalho vem antes do corpo: retry-after-ms, depois Retry-After em segundos ou data', () => {
  const body = bodyAsking('2030-01-01T00:00:10Z')
  const ms = new Headers({ 'retry-after-ms': '250', 'retry-after': '3' })
  assert.deepEqual(waitOf(DECLARED, 429, ms, body, NOW), { kind: 'WAIT', ms: 250 })
  assert.deepEqual(waitOf(DECLARED, 429, new Headers({ 'retry-after': '3' }), body, NOW), {
    kind: 'WAIT',
    ms: 3000,
  })
  const date = new Headers({ 'retry-after': 'Tue, 01 Jan 2030 00:00:05 GMT' })
  assert.deepEqual(waitOf({}, 429, date, null, NOW), { kind: 'WAIT', ms: 5000 })
})

test('uma espera acima do teto não se faz: 2 horas no corpo voltam TOO_LONG', () => {
  const body = bodyAsking('2030-01-01T02:00:00Z')
  assert.deepEqual(waitOf(DECLARED, 429, new Headers(), body, NOW), {
    kind: 'TOO_LONG',
    ms: 7_200_000,
  })
  const ceiling = new Headers({ 'retry-after-ms': String(MAX_WAIT_MS) })
  assert.deepEqual(waitOf({}, 429, ceiling, null, NOW), { kind: 'WAIT', ms: MAX_WAIT_MS })
})

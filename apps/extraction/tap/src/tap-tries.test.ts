// The waits the copy keeps (#1670): a 429 whose wait is in the body the connector declares, on the
// invented windowed list; the body is invented in the shape Nango documents (providers.yaml:16200).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector } from '@conexus/connectors'
import { sankhyaFake, WINDOWED } from '@conexus/connectors/testing'
import { sankhyaDouble, selected, tap } from './test-tap.ts'
import { rounds } from './test-window.ts'

const WAITING: Connector = {
  ...WINDOWED,
  waits: { body: { path: 'error.message', pattern: 'Retry after (\\S+Z)' } },
}

function busyFor(ms: number, now: () => number, times = 1) {
  let left = times
  return () => {
    if (left === 0) return null
    left -= 1
    const at = new Date(now() + ms).toISOString().replace('.000Z', 'Z')
    return Response.json(
      { error: { message: `Quota exceeded. Retry after ${at}` } },
      { status: 429 },
    )
  }
}

test('espera no corpo: o 429 que diz até quando esperar espera esse tempo e repete', async () => {
  const on = rounds({ connector: WAITING })
  on.fake.switches.answer = busyFor(10_000, () => on.clock.now)
  const run = await on.round()
  assert.equal(run.failed, null)
  assert.equal(run.records.length, 70)
  assert.deepEqual(run.waits, [10_000])
})

test('sem nada que diga a espera, a espera exponencial de hoje', async () => {
  const on = rounds()
  on.fake.switches.answer = busyFor(10_000, () => on.clock.now)
  const run = await on.round()
  assert.equal(run.failed, null)
  assert.deepEqual(run.waits, [2500], 'o conector não declara a espera no corpo')
})

test('uma espera acima de 30 minutos não se faz: a tabela para com COPY_SOURCE_UNREACHABLE, sem repetir', async () => {
  const on = rounds({ connector: WAITING })
  on.fake.switches.answer = busyFor(2 * 60 * 60_000, () => on.clock.now, 5)
  const run = await on.round()
  assert.partialDeepStrictEqual(run.failed, {
    code: 'COPY_SOURCE_UNREACHABLE',
    waitMs: 7_200_000,
  })
  assert.deepEqual(run.waits, [])
  assert.equal(run.asked.length, 1, 'uma chamada só')
})

test('a espera acima de 30 minutos também para uma consulta que não é página, sem repetir', async () => {
  const fake = sankhyaFake()
  fake.switches.busyReads = 5
  fake.switches.busyWait = { header: 'retry-after', value: '7200' }
  const run = await tap(sankhyaDouble(fake), { streams: [selected('TGFCAB', 'notas')] })
  assert.deepEqual(run.waits, [])
  assert.equal(fake.switches.busyReads, 4, 'um 429 só')
  assert.match(JSON.stringify(run.result), /COPY_SOURCE_UNREACHABLE/)
})

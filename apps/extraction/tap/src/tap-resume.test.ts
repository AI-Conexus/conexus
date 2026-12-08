import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  activated,
  lastState,
  monthsOf,
  NOW,
  recordsOf,
  sankhyaDouble,
  selected,
  tap,
  WINDOW,
} from './test-tap.ts'

test('a data que recua com uma passada inteira salva: a passada é planejada de novo, inteira, desde a data nova; a igual e a mais nova retomam', async () => {
  const run = await tap(sankhyaDouble(), { streams: WINDOW, startDate: '2026-10-01' })
  const middle = run.messages.filter(({ type }) => type === 'STATE')[0] ?? assert.fail()
  const saved = lastState({ ...run, messages: [middle] })
  const pass = saved.bookmarks.efd?.pass ?? assert.fail()
  async function again(startDate: string | null, state = saved) {
    const next = await tap(sankhyaDouble(), {
      streams: WINDOW,
      state,
      startDate,
      now: NOW + 60_000,
    })
    const versions = activated(next, 'efd').map((message) => message.version)
    return { months: monthsOf(next), versions }
  }
  for (const startDate of ['2026-08-01', null]) {
    const replanned = await again(startDate)
    assert.ok(replanned.months.includes('2026-08'), `${startDate}`)
    assert.deepEqual(replanned.versions, [NOW + 60_000], `${startDate}`)
  }
  const withPoint = await again('2026-08-01', {
    bookmarks: { efd: { replication_key_value: '2026-11', pass } },
  })
  assert.ok(withPoint.months.includes('2026-08'), 'replanejada inteira, não do ponto')
  for (const startDate of ['2026-10-01', '2026-11-01']) {
    assert.deepEqual((await again(startDate)).versions, [NOW], startDate)
  }
  const changed = await again('2026-08-01', {
    bookmarks: { efd: { pass: { ...pass, whole: false } } },
  })
  assert.equal(changed.months.includes('2026-08'), false, 'a passada que não é inteira retoma')
})

test('a leitura inteira que cai no meio segue numa rodada normal, com a mesma versão, e ativa uma vez só', async () => {
  const streams = [selected('TGFCAB', 'notas')]
  const double = sankhyaDouble()
  const clean = recordsOf(await tap(sankhyaDouble(), { streams, whole: ['TGFCAB'] }), 'notas')
  let pages = 0
  const broken = await tap(double, {
    streams,
    whole: ['TGFCAB'],
    fetch: async (request) => {
      const body = await request.clone().text()
      if (body.includes('"sql":"SELECT T.NUNOTA')) pages += 1
      return pages > 1 ? new Response('{}', { status: 400 }) : double.fake.handle(request)
    },
  })
  assert.notEqual(broken.code, 0)
  assert.equal(activated(broken, 'notas').length, 0, 'a que caiu não ativa')
  const read = recordsOf(broken, 'notas').length
  assert.ok(read > 0 && read < clean.length, `${read} de ${clean.length}`)

  const next = await tap(sankhyaDouble(), { streams, state: lastState(broken), now: NOW + 60_000 })
  assert.deepEqual(
    activated(next, 'notas').map((message) => message.version),
    [NOW],
  )
  assert.equal(read + recordsOf(next, 'notas').length, clean.length)
})

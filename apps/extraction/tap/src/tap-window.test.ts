// The windows of a first read (#1670): an invented list read in windows of 30 days, its double one
// item a day, read by the pass as a round reads it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WindowedAsk } from '@conexus/connectors/testing'
import { NOW } from './test-tap.ts'
import { DAY, rounds, START } from './test-window.ts'

const MARGIN = 10 * 60_000

/** The windows a round asked, each once, in order. */
function windowsOf(asked: readonly WindowedAsk[]) {
  const seen = asked.map(({ after, before }) => `${after} ${before}`)
  return [...new Set(seen)].map((each) => {
    const [after, before] = each.split(' ')
    return { after, before }
  })
}

function iso(at: number) {
  return new Date(at).toISOString()
}

test('janelas da primeira leitura: da data inicial até agora menos a margem, de 30 em 30 dias, cada uma com o começo e o fim', async () => {
  const { round } = rounds()
  const run = await round()
  assert.equal(run.failed, null)
  const start = Date.parse(START)
  const end = NOW - MARGIN
  assert.deepEqual(windowsOf(run.asked), [
    { after: iso(start), before: iso(start + 30 * DAY) },
    { after: iso(start + 30 * DAY), before: iso(start + 60 * DAY) },
    { after: iso(start + 60 * DAY), before: iso(end) },
  ])
  assert.ok(run.asked.every(({ after, before }) => after !== null && before !== null))
  assert.equal(run.records.length, 70, 'um item por dia desde a data inicial')
})

test('cursor perdido: a marca recusada na janela 2 recomeça a janela 2 na rodada seguinte, e não a 1', async () => {
  const { fake, round } = rounds()
  const second = iso(Date.parse(START) + 30 * DAY)
  let refused = false
  fake.switches.answer = ({ after, pageToken }) => {
    const refuse = !refused && after === second && pageToken !== null
    refused ||= refuse
    return refuse ? Response.json({ message: 'Page marker refused.' }, { status: 400 }) : null
  }
  const stopped = await round()
  assert.partialDeepStrictEqual(stopped.failed, { code: 'COPY_SOURCE_REFUSED' })
  const kept = stopped.states.at(-1)?.value.bookmarks.itens
  assert.partialDeepStrictEqual(kept, { pass: { at: 1, after: null } })
  const next = await round()
  assert.equal(next.failed, null)
  assert.deepEqual(next.asked[0], { after: second, before: next.asked[0]?.before, pageToken: null })
  assert.ok(
    next.asked.every(({ after }) => after !== iso(Date.parse(START))),
    'a janela 1 não se relê',
  )
})

test('o ponto no fim: entre as janelas o STATE não traz ponto novo; o final traz o relógio, e a rodada seguinte pede desde ele', async () => {
  const { round } = rounds()
  const first = await round()
  const points = first.states.map(({ value }) => value.bookmarks.itens?.replication_key_value)
  assert.ok(points.slice(0, -1).every((point) => point === undefined))
  assert.equal(points.at(-1), iso(NOW - MARGIN))
  const later = NOW + DAY
  const next = await round(later)
  assert.deepEqual(next.asked, [{ after: iso(NOW - MARGIN), before: null, pageToken: null }])
  assert.equal(
    next.states.at(-1)?.value.bookmarks.itens?.replication_key_value,
    iso(later - MARGIN),
  )
})

test('sem data inicial, a primeira janela começa na origem que a lista declara', async () => {
  const run = await rounds({ startDate: null }).round()
  assert.equal(run.failed, null)
  assert.equal(run.asked[0]?.after, '2004-04-01T00:00:00.000Z')
  assert.equal(run.records.length, 100)
})

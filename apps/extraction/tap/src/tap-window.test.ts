// The windows of a first read (#1670): an invented list read in windows of 30 days, its double one
// item a day, read by the pass as a round reads it.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TableColumn } from '@conexus/connectors'
import type { WindowedAsk } from '@conexus/connectors/testing'
import { WINDOWED, windowedFake } from '@conexus/connectors/testing'
import { z } from 'zod'
import type { Bookmark } from './messages.ts'
import { readTable } from './pass.ts'
import { senderOf, sessionFor } from './source.ts'
import { NOW } from './test-tap.ts'

const DAY = 24 * 60 * 60_000
const MARGIN = 10 * 60_000
const START = new Date(NOW - 70 * DAY).toISOString().slice(0, 10)
const COLUMNS: readonly TableColumn[] = [
  { name: 'id', type: 'text', description: null },
  { name: 'alterado', type: 'timestamp', description: null },
]

const Line = z.looseObject({ type: z.string(), record: z.looseObject({}).optional() })
const State = z.object({
  value: z.object({ bookmarks: z.record(z.string(), z.custom<Bookmark>()) }),
})

/** Rounds over one double, each at `now`, sharing the bookmarks a round leaves. */
function rounds(fake = windowedFake({ now: NOW, days: 100 })) {
  const bookmarks: Record<string, Bookmark> = {}
  async function round(now = NOW) {
    const lines: z.infer<typeof Line>[] = []
    const send = senderOf(WINDOWED, {
      fetch: (input, init) => fake.handle(new Request(input, init)),
      credential: fake.credential,
      now: () => now,
      timeoutMs: 60_000,
    })
    const table = WINDOWED.tables?.declared[0] ?? assert.fail()
    const from = fake.asked.length
    const failed = await readTable(
      {
        connector: WINDOWED,
        session: sessionFor(WINDOWED, { credential: fake.credential, send, now: () => now }),
        send,
        account: { ref: null },
        signal: AbortSignal.timeout(60_000),
      },
      { table, columns: COLUMNS, stream: 'itens', whole: false },
      {
        bookmarks,
        startDate: START,
        deps: {
          now: () => now,
          sleep: async () => undefined,
          random: () => 0.5,
          write: async (line) => {
            lines.push(Line.parse(JSON.parse(line)))
          },
          log: () => undefined,
        },
      },
    )
    const states = lines.filter(({ type }) => type === 'STATE').map((line) => State.parse(line))
    const records = lines.flatMap(({ record }) => (record === undefined ? [] : [record]))
    return { failed, states, records, asked: fake.asked.slice(from) }
  }
  return { fake, round }
}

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
  fake.switches.refuse = ({ after, pageToken }) => {
    const refuse = !refused && after === second && pageToken !== null
    refused ||= refuse
    return refuse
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

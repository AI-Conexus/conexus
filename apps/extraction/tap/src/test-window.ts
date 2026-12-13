// Rounds of the invented list read in windows (`WINDOWED`), read by the pass as a round reads it,
// on a clock that a wait moves: the tests of the windows, the pace and the waits share them.
import assert from 'node:assert/strict'
import type { Connector, TableColumn } from '@conexus/connectors'
import { WINDOWED, windowedFake } from '@conexus/connectors/testing'
import { z } from 'zod'
import { paceOf } from './budget.ts'
import type { Bookmark } from './messages.ts'
import { readTable } from './pass.ts'
import { senderOf, sessionFor } from './source.ts'
import { NOW } from './test-tap.ts'

export const DAY = 24 * 60 * 60_000
export const START = new Date(NOW - 70 * DAY).toISOString().slice(0, 10)

const Line = z.looseObject({ type: z.string(), record: z.looseObject({}).optional() })
const State = z.object({
  value: z.object({ bookmarks: z.record(z.string(), z.custom<Bookmark>()) }),
})

/** Rounds over one double, sharing the bookmarks a round leaves; each sleep moves the clock. */
export function rounds(
  a: Readonly<{
    connector?: Connector
    fake?: ReturnType<typeof windowedFake>
    table?: string
    bookmarks?: Record<string, Bookmark>
    startDate?: string | null
  }> = {},
) {
  const connector = a.connector ?? WINDOWED
  const fake = a.fake ?? windowedFake({ now: NOW, days: 100 })
  const bookmarks: Record<string, Bookmark> = a.bookmarks ?? {}
  const clock = { now: NOW }
  const waits: number[] = []
  const deps = {
    now: () => clock.now,
    sleep: async (ms: number) => {
      waits.push(ms)
      clock.now += ms
    },
    random: () => 0.5,
  }
  async function round(now = clock.now) {
    clock.now = now
    const lines: z.infer<typeof Line>[] = []
    const logs: Record<string, unknown>[] = []
    const send = senderOf(connector, {
      fetch: (input, init) => fake.handle(new Request(input, init)),
      credential: fake.credential,
      now: deps.now,
      timeoutMs: 60_000,
    })
    const name = a.table ?? 'itens'
    const table = connector.tables?.declared.find((each) => each.name === name) ?? assert.fail()
    const columns: readonly TableColumn[] =
      table.columns.kind === 'DECLARED'
        ? table.columns.columns.map(({ name: column, type }) => ({
            name: column,
            type,
            description: null,
          }))
        : assert.fail(`${name} declares its columns`)
    const from = { asked: fake.asked.length, details: fake.details.length, waits: waits.length }
    const pace = paceOf(connector.callLimit, deps)
    const reach = {
      connector,
      session: sessionFor(connector, { credential: fake.credential, send, now: deps.now }),
      send,
      account: { ref: null },
      signal: AbortSignal.timeout(60_000),
    }
    const failed = await readTable(
      pace === undefined ? reach : { ...reach, pace },
      { table, columns, stream: 'itens', whole: false },
      {
        bookmarks,
        startDate: a.startDate === undefined ? START : a.startDate,
        deps: {
          ...deps,
          write: async (line) => {
            lines.push(Line.parse(JSON.parse(line)))
          },
          log: (line) => {
            logs.push(z.record(z.string(), z.unknown()).parse(JSON.parse(line)))
          },
        },
      },
    )
    const states = lines.filter(({ type }) => type === 'STATE').map((line) => State.parse(line))
    const records = lines.flatMap(({ record }) => (record === undefined ? [] : [record]))
    const asked = fake.asked.slice(from.asked)
    const details = fake.details.slice(from.details)
    return { failed, states, records, asked, details, logs, waits: waits.slice(from.waits) }
  }
  return { fake, round, clock }
}

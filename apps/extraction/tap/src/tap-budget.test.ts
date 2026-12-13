// The pace of a copy under the connector's call limit (#1670): the invented windowed list, each
// call costing 60 of 100 units a minute, on a clock the pace's waits move.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector } from '@conexus/connectors'
import { WINDOWED, windowedFake } from '@conexus/connectors/testing'
import { paceOf } from './budget.ts'
import { NOW } from './test-tap.ts'
import { rounds } from './test-window.ts'

const MINUTE = 60_000

function costing(cost: number): Connector {
  return {
    ...WINDOWED,
    callLimit: { countedBy: 'ACCOUNT', units: 100, perMs: MINUTE },
    operations: WINDOWED.operations.map((operation) => ({ ...operation, cost })),
  }
}

test('com 100 unidades por minuto e custo 60, a segunda chamada espera a janela, e nenhuma janela móvel passa de 100', async () => {
  const fake = windowedFake({ now: NOW, days: 100 })
  const sentAt: number[] = []
  const { round, clock } = rounds({
    connector: costing(60),
    fake: {
      ...fake,
      handle: (request) => {
        if (new URL(request.url).pathname === '/itens') sentAt.push(clock.now)
        return fake.handle(request)
      },
    },
  })
  const run = await round()
  assert.equal(run.failed, null)
  assert.equal(run.records.length, 70)
  assert.ok(sentAt.length > 2)
  assert.equal(run.waits[0], MINUTE, 'a segunda chamada espera a primeira sair da janela')
  for (const at of sentAt) {
    const inWindow = sentAt.filter((other) => other > at - MINUTE && other <= at)
    assert.ok(inWindow.length * 60 <= 100, `${inWindow.length} calls in the minute to ${at}`)
  }
})

test('o ritmo deixa passar o que cabe e espera só o que falta para a mais velha sair', async () => {
  let now = 0
  const waits: number[] = []
  const pace = paceOf(
    { countedBy: 'ACCOUNT', units: 100, perMs: MINUTE },
    {
      now: () => now,
      sleep: async (ms) => {
        waits.push(ms)
        now += ms
      },
    },
  )
  assert.ok(pace !== undefined)
  const signal = new AbortController().signal
  await pace(40, signal)
  now = 10_000
  await pace(40, signal)
  now = 20_000
  await pace(40, signal)
  assert.deepEqual(waits, [40_000], 'a terceira espera a primeira sair, aos 60 s')
  assert.equal(
    paceOf({ countedBy: 'ACCOUNT' }, { now: () => 0, sleep: async () => undefined }),
    undefined,
  )
})

test('cancelar a cópia acaba a espera do ritmo', async () => {
  const pace = paceOf(
    { countedBy: 'ACCOUNT', units: 100, perMs: MINUTE },
    { now: () => 0, sleep: () => new Promise(() => undefined) },
  )
  assert.ok(pace !== undefined)
  const stop = new AbortController()
  await pace(60, stop.signal)
  const waiting = pace(60, stop.signal)
  stop.abort(new Error('cancelled'))
  const stillWaiting = new Promise((_, reject) => {
    setTimeout(() => reject(new Error('still waiting')), 500).unref()
  })
  await assert.rejects(Promise.race([waiting, stillWaiting]), /cancelled/)
})

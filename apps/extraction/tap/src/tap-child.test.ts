import assert from 'node:assert/strict'
import { test } from 'node:test'
import { z } from 'zod'
import type { TapState } from './messages.ts'
import type { Double, TapRun } from './test-tap.ts'
import { lastState, NOW, recordsOf, sankhyaDouble, selected, tap } from './test-tap.ts'

const STREAMS = [selected('TGFCAB', 'notas'), selected('TGFITE', 'itens')]
const INVOICED_AT = '2026-11-20 10:00:00'
const INVOICE = 900_001

type Row = Record<string, unknown>

async function firstLoad(startDate: string | null = null) {
  const double = sankhyaDouble()
  const run = await tap(double, { streams: STREAMS, startDate })
  assert.equal(run.code, 0, JSON.stringify(run.result))
  return { double, run, state: lastState(run) }
}

/** An order of the first load whose items all have a change date older than the point. */
function orderOf(run: TapRun): number {
  const items = recordsOf(run, 'itens')
  const undated = new Set(items.filter((item) => item.dtalter === null).map((item) => item.nunota))
  const found = items.find((item) => !undated.has(item.nunota) && Number(item.qtdneg) >= 2)
  return Number(found?.nunota ?? assert.fail('an order of two units or more'))
}

async function invoice(
  double: Double,
  origin: number,
  a: Readonly<{ nunota?: number; quantidade?: number; dtalter?: string }> = {},
): Promise<void> {
  const body = { nunota: INVOICE, dtalter: INVOICED_AT, ...a }
  const answered = await double.fake.handle(
    new Request(`http://double/__teste/faturar/${origin}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  )
  assert.equal(answered.status, 200)
}

function next(double: Double, state: TapState, startDate: string | null = null) {
  return tap(double, { streams: STREAMS, state, startDate, now: NOW + 60_000 })
}

function of(run: TapRun, stream: string, nunota: number): readonly Row[] {
  return recordsOf(run, stream).filter((row) => Number(row.nunota) === nunota)
}

/** The lake's `current` of a round: the last record of each item. */
function latestItems(run: TapRun, nunota: number): readonly Row[] {
  return [...new Map(of(run, 'itens', nunota).map((row) => [row.sequencia, row])).values()]
}

test('o pedido faturado chega na rodada seguinte, entregue e fechado, com a data dele parada', async () => {
  const { double, run, state } = await firstLoad()
  const order = orderOf(run)
  const before = latestItems(run, order)
  await invoice(double, order)

  const after = await next(double, state)

  assert.equal(after.code, 0, JSON.stringify(after.result))
  const items = latestItems(after, order)
  assert.equal(items.length, before.length)
  for (const item of items) {
    const old = before.find((each) => each.sequencia === item.sequencia) ?? assert.fail()
    assert.deepEqual(
      [item.pendente, Number(item.qtdentregue), item.dtalter],
      ['N', Number(old.qtdneg), old.dtalter],
    )
  }
  assert.equal(of(after, 'notas', order).at(-1)?.pendente, 'N', 'o cabeçalho')
  assert.deepEqual(
    after.logs.filter((line) => line.event === 'CHILD_REREAD'),
    [
      { event: 'CHILD_REREAD', table: 'notas', parents: 1 },
      { event: 'CHILD_REREAD', table: 'itens', parents: 1 },
    ],
  )
})

test('o faturamento parcial traz a quantidade entregue, e o pedido segue pendente', async () => {
  const { double, run, state } = await firstLoad()
  const order = orderOf(run)
  await invoice(double, order, { quantidade: 1 })

  const items = latestItems(await next(double, state), order)

  assert.ok(items.length > 0)
  for (const item of items) assert.equal(Number(item.qtdentregue), Math.min(1, Number(item.qtdneg)))
  assert.ok(items.some((item) => item.pendente === 'S' && Number(item.qtdentregue) === 1))
})

test('a devolução relê a nota faturada, que recebe a quantidade devolvida', async () => {
  const { double, run, state } = await firstLoad()
  const order = orderOf(run)
  await invoice(double, order)
  const invoiced = await next(double, state)
  const other = recordsOf(run, 'itens').find((item) => Number(item.nunota) !== order)
  const later = { nunota: INVOICE + 1, dtalter: '2026-11-25 10:00:00' }
  await invoice(double, Number(other?.nunota ?? assert.fail('outro pedido')), later)
  const moved = await next(double, lastState(invoiced))
  const point = lastState(moved).bookmarks.itens?.replication_key_value ?? assert.fail()
  assert.ok(point > INVOICED_AT.replace(' ', 'T'), 'a nota faturada ficou fora da margem')
  await invoice(double, INVOICE, { nunota: INVOICE + 2, dtalter: '2026-11-26 10:00:00' })

  const returned = await next(double, lastState(moved))

  const items = latestItems(returned, INVOICE)
  assert.ok(items.length > 0, 'a nota faturada volta pela origem da devolução')
  assert.ok(items.every((item) => Number(item.qtdentregue) > 0))
})

test('a primeira carga e a leitura inteira não releem pai nenhum', async () => {
  const double = sankhyaDouble()
  const loaded = await tap(double, { streams: STREAMS })
  await invoice(double, orderOf(loaded))
  const dated = await tap(double, { streams: STREAMS, startDate: '2026-11-01' })

  const whole = await tap(double, {
    streams: STREAMS,
    state: lastState(loaded),
    whole: ['TGFCAB', 'TGFITE'],
    now: NOW + 60_000,
  })

  for (const run of [loaded, dated, whole]) {
    assert.equal(run.code, 0)
    assert.equal(run.logs.filter((line) => line.event === 'CHILD_REREAD').length, 0)
  }
  const keys = recordsOf(whole, 'itens').map((row) => `${row.nunota}/${row.sequencia}`)
  assert.equal(new Set(keys).size, keys.length)
})

test('com data inicial, o pai não traz a linha que a leitura inteira deixa de fora', async () => {
  const since = '2026-10-01'
  const { double, run, state } = await firstLoad(since)
  assert.ok(state.bookmarks.itens?.replication_key_value, 'a rodada seguinte lê pelo que mudou')
  const unlimited = await tap(sankhyaDouble(), { streams: STREAMS })
  const old = recordsOf(unlimited, 'itens').find(
    (item) => item.dtalter !== null && String(item.dtalter) < since,
  )
  const order = Number(old?.nunota ?? assert.fail('um pedido anterior à data'))
  assert.equal(of(run, 'itens', order).length, 0)
  await invoice(double, order)

  const after = await next(double, state, since)

  assert.equal(after.code, 0, JSON.stringify(after.result))
  assert.equal(after.logs.filter((line) => line.event === 'CHILD_REREAD').length, 2)
  assert.equal(of(after, 'itens', order).length, 0)
  assert.equal(of(after, 'notas', order).length, 0)
  assert.ok(latestItems(after, INVOICE).length > 0)
})

test('a rodada que cai na releitura a retoma, e só então move o ponto', async () => {
  const { double, run, state } = await firstLoad()
  const order = orderOf(run)
  const point = state.bookmarks.itens?.replication_key_value ?? assert.fail()
  await invoice(double, order)
  const streams = [selected('TGFITE', 'itens')]

  const broken = await tap(double, {
    streams,
    state,
    now: NOW + 60_000,
    fetch: async (request) => {
      const body = await request.clone().text()
      return body.includes(`T.NUNOTA IN (${order})`)
        ? new Response('{}', { status: 400 })
        : double.fake.handle(request)
    },
  })

  assert.notEqual(broken.code, 0)
  const stopped = lastState(broken).bookmarks.itens ?? assert.fail()
  assert.equal(stopped.replication_key_value, point)
  assert.deepEqual(stopped.pass?.filters[stopped.pass.at], {
    kind: 'KEYS',
    columns: ['NUNOTA'],
    values: [[String(order)]],
  })

  const resumed = await tap(double, { streams, state: lastState(broken), now: NOW + 120_000 })

  assert.equal(resumed.code, 0)
  assert.ok(latestItems(resumed, order).every((item) => item.pendente === 'N'))
  assert.equal(of(resumed, 'itens', INVOICE).length, 0, 'a passada normal não se repete')
  const reached = lastState(resumed).bookmarks.itens?.replication_key_value
  assert.equal(reached, '2026-11-20T09:50:00')
})

test('a leitura das origens que falha para a tabela, sem mover o ponto', async () => {
  const { double, run, state } = await firstLoad()
  await invoice(double, orderOf(run))

  const failed = await tap(double, {
    streams: STREAMS,
    state,
    now: NOW + 60_000,
    fetch: async (request) => {
      const body = await request.clone().text()
      return body.includes('SELECT DISTINCT V.NUNOTAORIG')
        ? new Response('{}', { status: 400 })
        : double.fake.handle(request)
    },
  })

  assert.notEqual(failed.code, 0)
  assert.deepEqual(
    failed.messages.filter(({ type }) => type === 'RECORD'),
    [],
  )
  assert.deepEqual(
    failed.messages.filter(({ type }) => type === 'STATE'),
    [],
  )
})

test('as linhas do pai não movem o ponto quando a leitura do que mudou vem sem linha', async () => {
  const { double, run, state } = await firstLoad()
  const order = orderOf(run)
  await invoice(double, order)
  const point = state.bookmarks.itens?.replication_key_value ?? assert.fail()

  const after = await tap(double, {
    streams: [selected('TGFITE', 'itens')],
    state,
    now: NOW + 60_000,
    fetch: async (request) => {
      const body = await request.clone().text()
      const answered = await double.fake.handle(request)
      const own = body.includes('FROM TGFITE T WHERE T.DTALTER >=')
      if (!own) return answered
      const counted = body.includes('SELECT COUNT(*)')
      const sent = z.looseObject({ responseBody: z.looseObject({}) }).parse(await answered.json())
      const rows = counted ? [[0]] : []
      return Response.json({ ...sent, responseBody: { ...sent.responseBody, rows } })
    },
  })

  assert.equal(after.code, 0, JSON.stringify(after.result))
  assert.ok(latestItems(after, order).length > 0)
  assert.equal(lastState(after).bookmarks.itens?.replication_key_value, point)
})

// Where a copy stops and reads from again (#1918): the saved point of a source table, against the
// Sankhya double on its own clock.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sankhyaFake } from '@conexus/connectors/testing'
import { z } from 'zod'
import type { TapState } from './messages.ts'
import type { TapRun } from './test-tap.ts'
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

const NOTAS = [selected('TGFCAB', 'notas')]
const Rows = z.looseObject({ responseBody: z.looseObject({}) })

/** One double, with what a test changes in it and a switch that answers a table with no row: every page empty and every count 0. */
function sankhya() {
  const fake = sankhyaFake({ now: () => NOW })
  const double = sankhyaDouble(fake)
  let emptied = false
  async function note(nunota: number, dtalter: string, acao: 'ALTERAR' | 'CRIAR' = 'ALTERAR') {
    const url = new URL(`/__teste/notas/${nunota}`, double.connector.origin)
    const body = JSON.stringify({ acao, dtalter })
    const answer = await fake.handle(new Request(url, { method: 'POST', body }))
    assert.equal(answer.status, 200)
  }
  async function price(codprod: number, acao: string, vlrvenda?: string) {
    const url = new URL(`/__teste/precos/${codprod}`, double.connector.origin)
    const body = JSON.stringify({ acao, vlrvenda })
    const answer = await fake.handle(new Request(url, { method: 'POST', body }))
    assert.equal(answer.status, 200)
  }
  async function handle(request: Request) {
    const sql = await request.clone().text()
    const paged = sql.includes('FETCH NEXT')
    const counted = sql.includes('COUNT(*) AS N FROM')
    const answer = await fake.handle(request)
    if (!emptied || !(paged || counted)) return answer
    const body = Rows.parse(await answer.json())
    const rows = paged ? [] : [[0]]
    return Response.json({ ...body, responseBody: { ...body.responseBody, rows } })
  }
  function round(
    a: Readonly<{
      streams?: readonly unknown[]
      state?: TapState
      whole?: readonly string[]
      empty?: boolean
    }> = {},
  ): Promise<TapRun> {
    emptied = a.empty === true
    const { empty: _, streams = NOTAS, ...rest } = a
    return tap(double, { streams, fetch: handle, ...rest })
  }
  return { note, price, round }
}

function ids(run: TapRun) {
  return recordsOf(run, 'notas').map((row) => Number(row.nunota))
}

function point(run: TapRun) {
  return lastState(run).bookmarks.notas?.replication_key_value
}

test('uma data no futuro não cega a cópia: a nota mudada depois chega, e o ponto fica no passado', async () => {
  const { note, round } = sankhya()
  await note(100000, '2099-01-01 00:00:00')
  const first = await round()
  assert.ok((point(first) ?? '') < '2026-11-24', String(point(first)))
  await note(100001, '2026-11-23 10:00:00')
  const next = await round({ state: lastState(first) })
  assert.ok(ids(next).includes(100001))
})

test('o ponto já no futuro dá uma leitura inteira, e depois só o que mudou', async () => {
  const { round } = sankhya()
  const spoiled = { bookmarks: { notas: { replication_key_value: '2099-01-01T00:00:00' } } }
  const all = ids(await round())
  const healed = await round({ state: spoiled })
  assert.equal(ids(healed).length, all.length)
  assert.equal(activated(healed, 'notas').length, 1)
  assert.ok((point(healed) ?? '9999') < '2026-11-24', String(point(healed)))
  const next = await round({ state: lastState(healed) })
  assert.ok(ids(next).length < all.length)
  assert.equal(activated(next, 'notas').length, 0)
})

test('um ponto adiante por menos de um dia é do fuso, não estragado', async () => {
  const { round } = sankhya()
  const ahead = { bookmarks: { notas: { replication_key_value: '2026-11-25T09:00:00' } } }
  const run = await round({ state: ahead })
  assert.equal(activated(run, 'notas').length, 0)
})

test('o ponto volta 10 minutos: a nota carimbada antes e gravada depois da rodada chega', async () => {
  const { note, round } = sankhya()
  await note(100000, '2026-11-23 12:00:30')
  const first = await round()
  assert.equal(point(first), '2026-11-23T11:50:30')
  await note(100001, '2026-11-23 11:50:30')
  const next = await round({ state: lastState(first) })
  assert.ok(ids(next).includes(100001))
})

test('a leitura do que mudou que volta vazia não move o ponto, e as duas mudanças chegam depois', async () => {
  const { note, round } = sankhya()
  const first = await round()
  await note(100000, '2026-11-23 09:00:00')
  await note(100001, '2026-11-23 10:00:00')
  const wrong = await round({ state: lastState(first), empty: true })
  assert.equal(wrong.code, 0)
  assert.equal(point(wrong), point(first))
  const next = await round({ state: lastState(wrong) })
  assert.ok(ids(next).includes(100000) && ids(next).includes(100001))
})

test('a leitura inteira pedida que volta vazia não guarda ponto, e a rodada seguinte lê tudo', async () => {
  const { round } = sankhya()
  const first = await round()
  const empty = await round({ state: lastState(first), whole: ['TGFCAB'], empty: true })
  assert.equal(activated(empty, 'notas').length, 1)
  assert.deepEqual(lastState(empty).bookmarks.notas, {
    source: { version: NOW, before: 0, after: 0 },
  })
  const next = await round({ state: lastState(empty) })
  assert.equal(ids(next).length, ids(first).length)
  assert.equal(activated(next, 'notas').length, 1)
})

test('a passada que trouxe linhas e termina numa página vazia guarda o ponto', async () => {
  const { round } = sankhya()
  const whole = await round()
  const middle = whole.messages.find(({ type }) => type === 'STATE') ?? assert.fail()
  const state = lastState({ ...whole, messages: [middle] })
  assert.ok(state.bookmarks.notas?.pass !== undefined)
  const resumed = await round({ state, empty: true })
  assert.deepEqual(ids(resumed), [])
  assert.equal(point(resumed), point(whole))
})

test('a janela relida que volta vazia mantém o mês salvo e ainda diz o que releu', async () => {
  const { round } = sankhya()
  const state = { bookmarks: { efd: { replication_key_value: '2026-09' } } }
  const run = await round({ streams: WINDOW, state, empty: true })
  assert.deepEqual(monthsOf(run), [])
  assert.deepEqual(lastState(run).bookmarks.efd, {
    replication_key_value: '2026-09',
    reread: { from: '2026-09', to: '2026-11', version: NOW },
  })
})

const PRECOS = [selected('TGFEXC', 'precos')]

test('o preço sem data chega na rodada seguinte: o novo, o mudado e, sem o apagado, a troca da versão', async () => {
  const { price, round } = sankhya()
  function prices(run: TapRun) {
    return recordsOf(run, 'precos').map((row) => [row.codprod, row.vlrvenda, row.dhaltreg])
  }
  const first = await round({ streams: PRECOS })
  assert.deepEqual(prices(first), [
    [10, '12.50', null],
    [11, '8.00', null],
    [12, '30.00', '2026-11-10T08:00:00'],
  ])
  await price(13, 'CRIAR', '5.00')
  await price(10, 'ALTERAR', '14.00')
  await price(11, 'APAGAR')
  const next = await round({ streams: PRECOS, state: lastState(first) })
  assert.deepEqual(prices(next), [
    [10, '14.00', null],
    [12, '30.00', '2026-11-10T08:00:00'],
    [13, '5.00', null],
  ])
  assert.equal(activated(next, 'precos').length, 1)
})

test('de só o que mudou para inteira: o ponto salvo não conta, e a primeira rodada troca a versão', async () => {
  const { round } = sankhya()
  const saved = { bookmarks: { precos: { replication_key_value: '2026-11-09T00:00:00' } } }
  const run = await round({ streams: PRECOS, state: saved })
  assert.equal(recordsOf(run, 'precos').length, 3)
  assert.equal(activated(run, 'precos').length, 1)
  assert.deepEqual(lastState(run).bookmarks.precos, {})
})

test('a leitura por data parada no meio de uma tabela agora inteira termina, e a seguinte lê tudo', async () => {
  const { round } = sankhya()
  const stopped = {
    version: NOW - 1,
    filters: [{ kind: 'SINCE' as const, column: 'DHALTREG', after: '2026-11-09T00:00:00' }],
    at: 0,
    after: null,
    point: '2026-11-10T07:50:00',
    whole: false,
    brought: false,
    plannedSince: null,
  }
  const ended = await round({
    streams: PRECOS,
    state: { bookmarks: { precos: { pass: stopped } } },
  })
  assert.equal(ended.code, 0)
  assert.equal(recordsOf(ended, 'precos').length, 1)
  assert.equal(activated(ended, 'precos').length, 0)
  const next = await round({ streams: PRECOS, state: lastState(ended) })
  assert.equal(recordsOf(next, 'precos').length, 3)
  assert.equal(activated(next, 'precos').length, 1)
})

// A table read key by key through a detail (#1670), on the invented windowed list: its list is paged
// by cursor, ten keys a page, and each key is read whole.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector } from '@conexus/connectors'
import { WINDOWED, windowedFake } from '@conexus/connectors/testing'
import { z } from 'zod'
import type { Bookmark } from './messages.ts'
import { NOW } from './test-tap.ts'
import { rounds, START } from './test-window.ts'

function refusing(ids: readonly string[], status: number, times = Number.POSITIVE_INFINITY) {
  let left = times
  return (id: string) => {
    if (!ids.includes(id) || left === 0) return null
    left -= 1
    return Response.json({ message: 'Refused.' }, { status })
  }
}

function lastPass(run: Awaited<ReturnType<ReturnType<typeof rounds>['round']>>) {
  return run.states.at(-1)?.value.bookmarks.itens?.pass
}

test('um item recusado de vez na primeira chave de uma página por cursor para a tabela sem perder o lugar: a rodada seguinte segue dele', async () => {
  const fake = windowedFake({ now: NOW, days: 100 })
  fake.switches.detail = refusing(['i10'], 400)
  const on = rounds({ fake, table: 'detalhes' })
  const stopped = await on.round()
  assert.partialDeepStrictEqual(stopped.failed, { code: 'COPY_SOURCE_REFUSED' })
  assert.partialDeepStrictEqual(lastPass(stopped)?.after, { kind: 'DETAIL', keys: ['i10'] })
  fake.switches.detail = () => null
  const next = await on.round()
  assert.equal(next.failed, null)
  assert.equal(next.details[0], 'i10', 'the next round starts at the refused key')
  assert.equal(next.asked[0]?.pageToken, '20', 'and the list goes on after its page')
})

test('o status que o detalhe declara em skips pula o item, e a tabela segue', async () => {
  const fake = windowedFake({ now: NOW, days: 100 })
  fake.switches.detail = refusing(['i10'], 404)
  const run = await rounds({ fake, table: 'detalhes' }).round()
  assert.equal(run.failed, null)
  assert.equal(run.records.length, 99)
  assert.deepEqual(
    run.logs.filter(({ event }) => event === 'KEY_SKIPPED'),
    [{ event: 'KEY_SKIPPED', table: 'itens', status: 404 }],
    'one line, with the status and never the key',
  )
})

test('um id que a entrada do detalhe recusa é pulado sem chamada, e a cópia não cai', async () => {
  const fake = windowedFake({ now: NOW, days: 100 })
  fake.switches.ids = ['X-1']
  const run = await rounds({ fake, table: 'detalhes' }).round()
  assert.equal(run.failed, null)
  assert.equal(run.records.length, 100)
  assert.ok(!run.details.includes('X-1'))
  assert.equal(run.logs.filter(({ event }) => event === 'KEY_SKIPPED').length, 1)
})

test('um 429 com espera numa chave do meio da página espera essa espera antes de pedir a chave de novo', async () => {
  const fake = windowedFake({ now: NOW, days: 100 })
  let busy = 1
  fake.switches.detail = (id) => {
    if (id !== 'i5' || busy === 0) return null
    busy -= 1
    return new Response('{}', { status: 429, headers: { 'retry-after-ms': '7000' } })
  }
  const run = await rounds({ fake, table: 'detalhes' }).round()
  assert.equal(run.failed, null)
  assert.deepEqual(run.waits, [7000])
  assert.equal(run.details.filter((id) => id === 'i5').length, 2)
})

test('um lugar de detalhe salvo numa tabela que já não tem detalhe solta o lugar, e a rodada seguinte relê a janela', async () => {
  const start = new Date(Date.parse(START)).toISOString()
  const bookmarks: Record<string, Bookmark> = {
    itens: {
      pass: {
        version: NOW,
        filters: [
          {
            kind: 'BETWEEN',
            column: 'alterado',
            after: start,
            before: new Date(NOW).toISOString(),
          },
        ],
        at: 0,
        after: { kind: 'DETAIL', keys: ['i5'], within: null, list: null, rows: 10, failed: null },
        point: null,
        whole: true,
        brought: true,
        plannedSince: START,
      },
    },
  }
  const on = rounds({ connector: WINDOWED satisfies Connector, bookmarks })
  const stopped = await on.round()
  assert.partialDeepStrictEqual(stopped.failed, { system: { code: 'PLACE_UNKNOWN' } })
  assert.equal(lastPass(stopped)?.after, null)
  const next = await on.round()
  assert.equal(next.failed, null)
})

/** The windowed connector whose `detalhes` detail also requires a field the kit never fills. */
function strictDetail(): Connector {
  const tables = WINDOWED.tables ?? assert.fail()
  const declared = tables.declared.map((table) => {
    const { source } = table
    if (source.kind !== 'OPERATION' || source.detail === undefined) return table
    const { input } = source.detail.operation
    if (!(input instanceof z.ZodObject)) return assert.fail()
    const operation = { ...source.detail.operation, input: input.extend({ formato: z.string() }) }
    return { ...table, source: { ...source, detail: { ...source.detail, operation } } }
  })
  return { ...WINDOWED, tables: { ...tables, declared } }
}

test('a entrada do detalhe que recusa algo além da chave para a tabela com COPY_SOURCE_UNREADABLE, sem pular chave nem esvaziar a tabela', async () => {
  const run = await rounds({ connector: strictDetail(), table: 'detalhes' }).round()
  assert.partialDeepStrictEqual(run.failed, { code: 'COPY_SOURCE_UNREADABLE' })
  assert.equal(run.records.length, 0)
  assert.deepEqual(run.details, [])
})

test('um 503 que não passa numa chave do meio: a primeira falha conta como a primeira tentativa, com espera e linha, e são 5 ao todo', async () => {
  const fake = windowedFake({ now: NOW, days: 100 })
  fake.switches.detail = refusing(['i5'], 503)
  const run = await rounds({ fake, table: 'detalhes' }).round()
  assert.partialDeepStrictEqual(run.failed, { code: 'COPY_SOURCE_UNREACHABLE' })
  assert.equal(run.details.filter((id) => id === 'i5').length, 5)
  const tries = run.logs.filter(({ event }) => event === 'PAGE_RETRIED' || event === 'PAGE_FAILED')
  assert.deepEqual(
    tries.map(({ event, attempt }) => `${event} ${attempt}`),
    ['PAGE_RETRIED 1', 'PAGE_RETRIED 2', 'PAGE_RETRIED 3', 'PAGE_RETRIED 4', 'PAGE_FAILED 5'],
  )
  assert.equal(run.waits.length, 4)
})

test('a espera de uma rodada não passa para a seguinte: a rodada seguinte pede a chave antes de esperar', async () => {
  const fake = windowedFake({ now: NOW, days: 100 })
  fake.switches.detail = (id) =>
    id === 'i5'
      ? new Response('{}', { status: 429, headers: { 'retry-after-ms': '600000' } })
      : null
  const on = rounds({ fake, table: 'detalhes' })
  const first = await on.round()
  assert.partialDeepStrictEqual(first.failed, { code: 'COPY_SOURCE_UNREACHABLE' })
  const next = await on.round(on.clock.now + 6 * 60 * 60_000)
  assert.equal(
    next.details.filter((id) => id === 'i5').length,
    5,
    'the five tries belong to the new round',
  )
  assert.equal(next.logs.find(({ event }) => event === 'PAGE_RETRIED')?.status, 429)
})

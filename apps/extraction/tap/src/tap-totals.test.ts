// The system's count of a whole pass (#1460): asked before its first page and after its last, carried
// by the finished bookmark, and never able to stop the copy.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { googleAgendaFake, sankhyaFake } from '@conexus/connectors/testing'
import type { TapState } from './messages.ts'
import type { TapRun } from './test-tap.ts'
import {
  activated,
  googleAgendaDouble,
  lastState,
  NOW,
  recordsOf,
  sankhyaDouble,
  selected,
  tap,
  WINDOW,
} from './test-tap.ts'

const NOTAS = [selected('TGFCAB', 'notas')]

type Spoil = (count: number) => Response | undefined

/** One double, its rounds and the counts each one asked of it. */
function sankhya() {
  const fake = sankhyaFake({ now: () => NOW })
  const double = sankhyaDouble(fake)
  async function createNote(nunota: number) {
    const url = new URL(`/__teste/notas/${nunota}`, double.connector.origin)
    const body = JSON.stringify({ acao: 'CRIAR' })
    assert.equal((await fake.handle(new Request(url, { method: 'POST', body }))).status, 200)
  }
  async function round(
    a: Readonly<{
      streams?: readonly unknown[]
      state?: TapState
      whole?: readonly string[]
      startDate?: string
      now?: number
      spoil?: Spoil
      pagesBeforeFailure?: number
    }> = {},
  ): Promise<TapRun & { counts: number }> {
    const { spoil, pagesBeforeFailure = Number.POSITIVE_INFINITY, streams = NOTAS, ...rest } = a
    let counts = 0
    let pages = 0
    const run = await tap(double, {
      streams,
      ...rest,
      async fetch(request) {
        const sql = await request.clone().text()
        if (sql.includes('FETCH NEXT')) pages += 1
        if (sql.includes('FETCH NEXT') && pages > pagesBeforeFailure)
          return new Response('{}', { status: 400 })
        if (!sql.includes('COUNT(*) AS N FROM')) return fake.handle(request)
        counts += 1
        return spoil?.(counts) ?? fake.handle(request)
      },
    })
    return { ...run, counts }
  }
  return { createNote, round }
}

function source(run: TapRun, stream = 'notas') {
  return lastState(run).bookmarks[stream]?.source
}

test('a passada inteira traz a contagem do sistema antes e depois, no intervalo que ela lê', async () => {
  for (const [what, streams, stream, startDate] of [
    ['por mês', WINDOW, 'efd', undefined],
    ['por mês, desde uma data', WINDOW, 'efd', '2026-09-15'],
    ['pelo que mudou, desde uma data', [selected('TGFITE', 'itens')], 'itens', '2026-10-20'],
  ] as const) {
    const run = await sankhya().round({ streams, ...(startDate ? { startDate } : {}) })
    const rows = recordsOf(run, stream).length
    assert.ok(rows > 0, what)
    assert.deepEqual(source(run, stream), { version: NOW, before: rows, after: rows }, what)
  }
})

test('a nota criada durante a leitura aparece na contagem de depois, não na de antes', async () => {
  const { createNote, round } = sankhya()
  const healthy = await round()
  const rows = recordsOf(healthy, 'notas').length
  const cut = await round({ whole: ['TGFCAB'], pagesBeforeFailure: 1 })
  assert.equal(cut.code, 1)
  assert.equal(source(cut), undefined, 'a que caiu não diz total')
  await createNote(9_000_000)

  const next = await round({ state: lastState(cut), now: NOW + 60_000 })

  assert.deepEqual(source(next), { version: NOW, before: rows, after: rows + 1 })
  assert.equal(activated(next, 'notas').length, 1)
})

test('a rodada normal não pede contagem do sistema; a tabela lida sempre inteira só conta quando o Hub pede', async () => {
  const { round } = sankhya()
  const streams = [selected('TGFNFE', 'nfe')]
  const normal = await round({ streams })
  const asked = await round({ streams, whole: ['TGFNFE'] })
  const rows = recordsOf(normal, 'nfe').length
  assert.equal(source(normal, 'nfe'), undefined)
  assert.deepEqual(source(asked, 'nfe'), { version: NOW, before: rows, after: rows })
  assert.equal(asked.counts, normal.counts + 2)

  const first = await round()
  const changed = await round({ state: lastState(first) })
  assert.ok(source(first), 'a primeira lê tudo, e conta')
  assert.equal(source(changed), undefined, 'a que lê o que mudou não conta')
})

test('a contagem que falha, antes ou depois, não para a cópia: ela termina sem totais', async () => {
  const { round } = sankhya()
  const healthy = await round()
  for (const failed of [1, healthy.counts]) {
    const run = await round({
      spoil: (count) => (count === failed ? new Response('{}', { status: 400 }) : undefined),
    })
    assert.equal(run.code, 0, `contagem ${failed}`)
    assert.equal(activated(run, 'notas').length, 1, `contagem ${failed}`)
    assert.equal(source(run), undefined, `contagem ${failed}`)
    assert.equal(recordsOf(run, 'notas').length, recordsOf(healthy, 'notas').length)
  }
})

test('a agenda do Google é lida inteira e não tem totais: a operação não conta', async () => {
  const double = await googleAgendaDouble(googleAgendaFake({ now: () => NOW }))
  const run = await tap(double, { streams: [selected('eventos', 'eventos')], whole: ['eventos'] })
  assert.equal(run.code, 0)
  assert.equal(activated(run, 'eventos').length, 1)
  assert.equal(source(run, 'eventos'), undefined)
})

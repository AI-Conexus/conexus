// A whole read brings every row: text keys in byte order (#1940), and the months as cut points (#1939).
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

const UNIDADES = [selected('TGFVOL', 'unidades')]
const Sent = z.looseObject({ requestBody: z.looseObject({ sql: z.string() }) })
const Answer = z.looseObject({
  responseBody: z.looseObject({ rows: z.array(z.array(z.unknown())) }),
})

type Change = Readonly<{
  sql?: (sql: string) => string
  rows?: (sql: string, rows: unknown[][]) => unknown[][]
}>

async function round(
  a: Readonly<{
    streams: readonly unknown[]
    state?: TapState
    startDate?: string
    now?: number
    whole?: readonly string[]
  }>,
  change: Change = {},
): Promise<TapRun & { asked: readonly string[] }> {
  const fake = sankhyaFake({ now: () => NOW })
  const asked: string[] = []
  const run = await tap(sankhyaDouble(fake), {
    ...a,
    async fetch(request) {
      const text = await request.clone().text()
      if (!text.includes('"sql"')) return fake.handle(request)
      const body = Sent.parse(JSON.parse(text))
      const sql = change.sql?.(body.requestBody.sql) ?? body.requestBody.sql
      asked.push(sql)
      const answer = await fake.handle(
        new Request(request.url, {
          method: 'POST',
          headers: request.headers,
          body: JSON.stringify({ ...body, requestBody: { ...body.requestBody, sql } }),
        }),
      )
      if (change.rows === undefined) return answer
      const given = Answer.parse(await answer.json())
      return Response.json({
        ...given,
        responseBody: { ...given.responseBody, rows: change.rows(sql, given.responseBody.rows) },
      })
    },
  })
  return { ...run, asked }
}

function units(run: TapRun) {
  return recordsOf(run, 'unidades').map((row) => String(row.codvol))
}

/** The page as `main` wrote it: the text key bare, sorted by the session and compared by bytes. */
function bare(sql: string): string {
  return sql.replace(/NLSSORT\(([^()]+), 'NLS_SORT=BINARY'\)/g, '$1')
}

test('unidades: as 25 chegam com a ordem por bytes; sem ela o dublê perde linhas como o Oracle', async () => {
  const run = await round({ streams: UNIDADES })
  assert.equal(run.code, 0)
  assert.equal(new Set(units(run)).size, 25)
  assert.equal(activated(run, 'unidades').length, 1)
  for (const sql of run.asked.filter((each) => each.includes('FROM TGFVOL T')))
    assert.doesNotMatch(sql.slice(sql.indexOf(' FROM ')), /(?<!NLSSORT\()T\.CODVOL/)
  const before = await round({ streams: UNIDADES }, { sql: bare })
  assert.equal(units(before).length, 12)
})

test('uma página fora da ordem: erro, nenhuma linha sai, e a rodada seguinte lê inteira', async () => {
  const failed = await round(
    { streams: UNIDADES },
    {
      rows: (sql, rows) =>
        sql.includes('FETCH NEXT') && sql.includes(' > ') ? rows.toReversed() : rows,
    },
  )
  assert.equal(failed.code, 1)
  assert.partialDeepStrictEqual(failed.result, {
    code: 'COPY_SOURCE_UNREADABLE',
    system: { code: 'PAGE_OUT_OF_ORDER' },
  })
  assert.deepEqual(failed.waits, [])
  assert.equal(activated(failed, 'unidades').length, 0)
  assert.deepEqual(lastState(failed).bookmarks.unidades, {})
  const next = await round({ streams: UNIDADES, state: lastState(failed) })
  assert.equal(new Set(units(next)).size, 25)
})

test('o lugar e o ponto que a imagem anterior guardou: chave com texto lê inteira, chave de número segue de onde parou', async () => {
  const pass = {
    version: 1,
    filters: [{ kind: 'ALL' as const }],
    at: 0,
    point: null,
    whole: true,
    brought: true,
    plannedSince: null,
  }
  const old = {
    bookmarks: {
      unidades: { pass: { ...pass, after: { kind: 'KEY' as const, after: ['kg'], rows: 100 } } },
    },
  }
  const run = await round({ streams: UNIDADES, state: old })
  assert.equal(new Set(units(run)).size, 25)
  const months = await round({
    streams: WINDOW,
    state: { bookmarks: { efd: { replication_key_value: '2026-11' } } },
  })
  assert.equal(recordsOf(months, 'efd').length, 12)
  assert.equal(activated(months, 'efd').length, 1)
  const again = await round({ streams: WINDOW, state: lastState(months) })
  assert.deepEqual(monthsOf(again), ['2026-10', '2026-11'])
  assert.equal(activated(again, 'efd').length, 0)
  const notas = [selected('TGFCAB', 'notas')]
  const since = await round({
    streams: notas,
    state: { bookmarks: { notas: { replication_key_value: '2026-11-24T00:00:00' } } },
  })
  assert.equal(activated(since, 'notas').length, 0)
})

test('a tabela mensal com ponto salvo e uma página fora da ordem: a rodada seguinte lê inteira, não do ponto', async () => {
  const state = {
    bookmarks: { efd: { replication_key_value: '2026-11', keyOrder: 'BYTES' as const } },
  }
  // The first row's CODEMP is past the second's: the guard judges only the columns before DTREF.
  const failed = await round(
    { streams: WINDOW, state },
    {
      rows: (sql, rows) =>
        sql.includes('FETCH NEXT')
          ? rows.map((row, at) => (at === 0 ? [2, ...row.slice(1)] : row))
          : rows,
    },
  )
  assert.equal(failed.code, 1)
  assert.partialDeepStrictEqual(failed.result, { system: { code: 'PAGE_OUT_OF_ORDER' } })
  const next = await round({ streams: WINDOW, state: lastState(failed) })
  assert.equal(recordsOf(next, 'efd').length, 12)
  assert.equal(activated(next, 'efd').length, 1)
})

test('custos com hora numa data que a página lê como dia: a página é boa e as 40 linhas chegam', async () => {
  const run = await round({ streams: [selected('TGFCUS', 'custos')] })
  assert.equal(run.code, 0)
  const rows = recordsOf(run, 'custos').map((row) => `${row.codprod} ${row.codlocal}`)
  assert.equal(new Set(rows).size, 40)
  assert.equal(activated(run, 'custos').length, 1)
})

test('um passe mensal salvo pela imagem anterior com o filtro que saiu: a tabela lê inteira e as outras seguem', async () => {
  const saved = JSON.parse(
    JSON.stringify({
      bookmarks: {
        efd: {
          pass: {
            version: 1,
            filters: [{ kind: 'MONTH', column: 'DTREF', month: '2026-08' }],
            at: 0,
            after: null,
            point: null,
            whole: true,
          },
        },
      },
    }),
  )
  const run = await round({ streams: WINDOW, state: saved })
  assert.equal(run.code, 0)
  assert.equal(recordsOf(run, 'efd').length, 12)
})

const CUTS: Readonly<Record<string, (months: unknown[][]) => unknown[][]>> = {
  inteira: (months) => months,
  'sem a primeira metade': (months) => months.slice(3),
  'sem a última metade': (months) => months.slice(0, 3),
  'sem um mês': (months) => months.toSpliced(2, 1),
  'fora de ordem': (months) => months.toReversed(),
  vazia: () => [],
}

test('a lista de meses incompleta: toda linha chega uma vez, com e sem data inicial', async () => {
  for (const [name, cut] of Object.entries(CUTS)) {
    const change: Change = { rows: (sql, rows) => (sql.includes('AS MES') ? cut(rows) : rows) }
    const all = await round({ streams: WINDOW }, change)
    assert.equal(all.code, 0, name)
    assert.equal(recordsOf(all, 'efd').length, 12, name)
    assert.equal(activated(all, 'efd').length, 1, name)
    const since = await round({ streams: WINDOW, startDate: '2026-09-10' }, change)
    assert.equal(recordsOf(since, 'efd').length, 8, name)
  }
})

test('a lista de meses inteira custa o mesmo: uma página e uma contagem por mês', async () => {
  const { asked } = await round({ streams: WINDOW })
  const reads = asked.filter(
    (sql) => sql.includes('FROM TGFEFDVMRSTDIA T') && !sql.includes('AS MES'),
  )
  const pages = reads.filter((sql) => sql.includes('FETCH NEXT'))
  assert.deepEqual([pages.length, reads.length - pages.length], [6, 6])
})

test('um passe mensal parado em agosto e retomado em novembro: setembro vem na rodada seguinte', async () => {
  let pages = 0
  const fake = sankhyaFake()
  const stopped = await tap(sankhyaDouble(fake), {
    streams: WINDOW,
    now: Date.parse('2026-08-20T15:00:00Z'),
    state: { bookmarks: { efd: { replication_key_value: '2026-08', keyOrder: 'BYTES' } } },
    fetch: async (request) => {
      const text = await request.clone().text()
      if (text.includes('FETCH NEXT') && ++pages > 1) return new Response('down', { status: 503 })
      return fake.handle(request)
    },
  })
  assert.equal(stopped.code, 1)
  const resumed = await tap(sankhyaDouble(fake), { streams: WINDOW, state: lastState(stopped) })
  const next = await tap(sankhyaDouble(fake), { streams: WINDOW, state: lastState(resumed) })
  assert.deepEqual(monthsOf(next), ['2026-08', '2026-09', '2026-10', '2026-11'])
})

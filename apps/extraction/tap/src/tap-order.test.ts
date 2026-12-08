// A whole read brings every row: text keys in byte order (#1940).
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
  const failed = await round(
    { streams: WINDOW, state },
    { rows: (sql, rows) => (sql.includes('FETCH NEXT') ? rows.toReversed() : rows) },
  )
  assert.equal(failed.code, 1)
  assert.partialDeepStrictEqual(failed.result, { system: { code: 'PAGE_OUT_OF_ORDER' } })
  const next = await round({ streams: WINDOW, state: lastState(failed) })
  assert.equal(recordsOf(next, 'efd').length, 12)
  assert.equal(activated(next, 'efd').length, 1)
})

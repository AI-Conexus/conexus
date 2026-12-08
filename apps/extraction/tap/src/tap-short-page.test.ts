// A page that comes short or empty is no end of a read (#1644): the Sankhya double with its page
// and count answers spoiled on the way back, and an offset list on the Mercado Livre double.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector, TableDeclaration } from '@conexus/connectors'
import { AccountRef, connectorOf } from '@conexus/connectors'
import { mercadoLivreFake, sankhyaFake } from '@conexus/connectors/testing'
import { z } from 'zod'
import type { Bookmark, TapState } from './messages.ts'
import { readTable } from './pass.ts'
import { senderOf, sessionFor } from './source.ts'
import type { TapRun } from './test-tap.ts'
import {
  activated,
  lastState,
  monthsOf,
  NOW,
  oauthSecret,
  recordsOf,
  sankhyaDouble,
  selected,
  tap,
  WINDOW,
} from './test-tap.ts'

const NOTAS = [selected('TGFCAB', 'notas')]
const WAITS = [2500, 4500, 8500, 16500]

const Answer = z.looseObject({ responseBody: z.looseObject({ rows: z.array(z.unknown()) }) })

/** One query of the round on its way back: a page or its count, which of them so far, and the rows the double answered. */
type Query = Readonly<{ kind: 'PAGE' | 'COUNT'; at: number; sql: string; rows: unknown[] }>
/** The rows the answer carries instead; undefined leaves it as the double gave it. */
type Spoil = (query: Query) => unknown[] | undefined | Promise<unknown[] | undefined>

function sankhya() {
  const fake = sankhyaFake({ now: () => NOW })
  const double = sankhyaDouble(fake)
  async function note(nunota: number, acao: 'ALTERAR' | 'CRIAR' | 'APAGAR', dtalter?: string) {
    const url = new URL(`/__teste/notas/${nunota}`, double.connector.origin)
    const body = JSON.stringify({ acao, dtalter })
    const answer = await fake.handle(new Request(url, { method: 'POST', body }))
    assert.equal(answer.status, 200)
  }
  async function round(
    a: Readonly<{ streams?: readonly unknown[]; state?: TapState; spoil?: Spoil }> = {},
  ): Promise<TapRun & { asked: readonly Pick<Query, 'kind' | 'sql'>[] }> {
    const asked: Pick<Query, 'kind' | 'sql'>[] = []
    const { spoil, streams = NOTAS, ...rest } = a
    const run = await tap(double, {
      streams,
      ...rest,
      async fetch(request) {
        const text = await request.clone().text()
        const kind = text.includes('FETCH NEXT')
          ? 'PAGE'
          : text.includes('COUNT(*) AS N FROM')
            ? 'COUNT'
            : null
        const answer = await fake.handle(request)
        if (kind === null) return answer
        asked.push({ kind, sql: text })
        const at = asked.filter((each) => each.kind === kind).length
        const body = Answer.parse(await answer.json())
        const rows = await spoil?.({ kind, at, sql: text, rows: body.responseBody.rows })
        return Response.json({
          ...body,
          responseBody: { ...body.responseBody, rows: rows ?? body.responseBody.rows },
        })
      },
    })
    return { ...run, asked }
  }
  return { note, round }
}

function ids(run: TapRun, stream = 'notas') {
  return recordsOf(run, stream).map((row) => Number(row.nunota))
}

function pagesOf(run: Readonly<{ asked: readonly Pick<Query, 'kind'>[] }>) {
  return run.asked.filter(({ kind }) => kind === 'PAGE').length
}

function pageEmptyOnce(page: number): Spoil {
  return ({ kind, at }) => (kind === 'PAGE' && at === page ? [] : undefined)
}

test('uma página vazia uma vez, qualquer que seja: a rodada completa com cada linha uma vez', async () => {
  const { round } = sankhya()
  const healthy = await round()
  const all = ids(healthy)
  assert.equal(all.length, 184)
  assert.ok(pagesOf(healthy) >= 3)
  for (let page = 1; page <= pagesOf(healthy); page++) {
    const run = await round({ spoil: pageEmptyOnce(page) })
    assert.equal(run.code, 0, `página ${page}`)
    assert.deepEqual(ids(run), all, `página ${page}`)
    assert.equal(activated(run, 'notas').length, 1)
  }
})

test('uma página que perdeu metade das linhas: a leitura segue da última chave e completa', async () => {
  const { round } = sankhya()
  const healthy = await round()
  for (let page = 1; page <= pagesOf(healthy); page++) {
    const run = await round({
      spoil: ({ kind, at, rows }) =>
        kind === 'PAGE' && at === page ? rows.slice(0, Math.floor(rows.length / 2)) : undefined,
    })
    assert.equal(run.code, 0, `página ${page}`)
    assert.deepEqual(ids(run), ids(healthy), `página ${page}`)
  }
})

test('tudo vazio de uma página em diante: a rodada falha sem ativar a versão, e a seguinte retoma da última chave', async () => {
  const { round } = sankhya()
  const healthy = await round()
  for (let page = 2; page <= pagesOf(healthy); page++) {
    let broken = false
    const failed = await round({
      spoil: ({ kind, at }) => {
        broken ||= kind === 'PAGE' && at === page
        return broken ? [] : undefined
      },
    })
    assert.equal(failed.code, 1, `página ${page}`)
    assert.equal(activated(failed, 'notas').length, 0)
    const saved = lastState(failed).bookmarks.notas?.pass
    const next = await round({ state: lastState(failed) })
    assert.equal(next.code, 0)
    assert.deepEqual([...ids(failed), ...ids(next)], ids(healthy), `página ${page}`)
    assert.partialDeepStrictEqual(activated(next, 'notas'), [{ version: saved?.version }])
  }
})

test('páginas sempre vazias com a contagem certa: cinco tentativas e a fonte fora de alcance', async () => {
  const { round } = sankhya()
  const run = await round({ spoil: ({ kind }) => (kind === 'PAGE' ? [] : undefined) })
  assert.equal(run.code, 1)
  assert.partialDeepStrictEqual(run.result, {
    code: 'COPY_SOURCE_UNREACHABLE',
    system: { status: 200, code: 'PAGE_MISSING' },
    table: 'notas',
  })
  assert.equal(pagesOf(run), 5)
  assert.deepEqual(run.waits, WAITS)
  assert.equal(activated(run, 'notas').length, 0)
})

test('a segunda página do que mudou vazia uma vez: toda mudança chega', async () => {
  const { note, round } = sankhya()
  const first = await round()
  const changed = ids(first).slice(0, 100)
  for (const nunota of changed) await note(nunota, 'ALTERAR', '2026-11-23 10:00:00')
  const next = await round({ state: lastState(first), spoil: pageEmptyOnce(2) })
  assert.equal(next.code, 0)
  const arrived = new Set(ids(next))
  assert.deepEqual(
    changed.filter((nunota) => !arrived.has(nunota)),
    [],
  )
})

test('um mês vazio entre outros: lido de novo se a contagem diz que há linhas, aceito se ela diz zero', async () => {
  const { round } = sankhya()
  const healthy = await round({ streams: WINDOW })
  const again = await round({ streams: WINDOW, spoil: pageEmptyOnce(2) })
  assert.equal(again.code, 0)
  assert.deepEqual(monthsOf(again), monthsOf(healthy))

  const gone = monthsOf(healthy)[1] ?? assert.fail()
  const emptied = await round({
    streams: WINDOW,
    spoil: ({ kind, sql }) => {
      if (!sql.includes(`${gone}-01`) || sql.indexOf(`${gone}-01`) > sql.indexOf(' AND '))
        return undefined
      return kind === 'PAGE' ? [] : [[0]]
    },
  })
  assert.equal(emptied.code, 0)
  assert.deepEqual(
    monthsOf(emptied),
    monthsOf(healthy).filter((month) => month !== gone),
  )
})

test('a última linha apagada ou uma criada no fim, no meio da leitura, não é erro', async () => {
  const { note, round } = sankhya()
  const healthy = await round()
  const last = ids(healthy).at(-1) ?? assert.fail()
  const pages = pagesOf(healthy)
  const deleted = await round({
    async spoil({ kind, at }) {
      if (kind === 'PAGE' && at === pages) await note(last, 'APAGAR')
      return undefined
    },
  })
  assert.equal(deleted.code, 0)
  assert.deepEqual(deleted.waits, [])
  const created = await round({
    async spoil({ kind, at }) {
      if (kind === 'COUNT' && at === 1) await note(last + 1000, 'CRIAR')
      return undefined
    },
  })
  assert.equal(created.code, 0)
  assert.deepEqual(created.waits, [])
})

const SELLER_PAGE = 50
const SALES_COLUMNS = [{ name: 'id', type: 'bigint', description: null }] as const

const MERCADO_LIVRE: Connector = connectorOf('mercado-livre') ?? assert.fail()
const ORDERS = MERCADO_LIVRE.operations.find(({ id }) => id === 'pedidos') ?? assert.fail()

const SALES: TableDeclaration = {
  ...(connectorOf('hubspot')?.tables?.declared[0] ?? assert.fail()),
  source: { kind: 'OPERATION', operation: ORDERS.id, input: {} },
  key: ['id'],
  mode: { kind: 'FULL' },
  columns: {
    kind: 'DECLARED',
    columns: [{ name: 'id', type: 'bigint', path: 'id', description: null }],
  },
}

/** Passes of the Mercado Livre sales, an offset list: each page from the offset `from` on answers no row, `times` times. */
async function salesRounds() {
  const fake = mercadoLivreFake()
  const credential = await oauthSecret(MERCADO_LIVRE, fake)
  const send = senderOf(MERCADO_LIVRE, {
    fetch: (input, init) => fake.handle(new Request(input, init)),
    credential,
    now: () => NOW,
    timeoutMs: 60_000,
  })
  const bookmarks: Record<string, Bookmark> = {}
  return async function round(a: Readonly<{ times?: number; total?: number; from?: number }> = {}) {
    let left = a.times ?? 0
    const offsets: number[] = []
    const messages: { type: string; record?: { id?: unknown } }[] = []
    const spoiled: typeof send = async (request, b) => {
      const answer = await send(request, b)
      const offset = Number(request.query?.offset)
      offsets.push(offset)
      if (offset < (a.from ?? SELLER_PAGE) || left === 0 || !('status' in answer)) return answer
      left -= 1
      const body = z.looseObject({ paging: z.looseObject({}) }).parse(answer.body)
      const paging = a.total === undefined ? body.paging : { ...body.paging, total: a.total }
      return { ...answer, body: { ...body, results: [], paging } }
    }
    const failed = await readTable(
      {
        connector: MERCADO_LIVRE,
        session: sessionFor(MERCADO_LIVRE, { credential, send, now: () => NOW }),
        send: spoiled,
        account: { ref: AccountRef.parse(fake.switches.account.ref) },
        signal: new AbortController().signal,
      },
      { table: SALES, columns: SALES_COLUMNS, stream: 'vendas', whole: false },
      {
        bookmarks,
        startDate: null,
        deps: {
          now: () => NOW,
          sleep: async () => undefined,
          random: () => 0.5,
          write: async (line) => {
            messages.push(JSON.parse(line))
          },
          log: () => undefined,
        },
      },
    )
    return {
      failed,
      offsets,
      saved: bookmarks.vendas?.pass,
      ids: messages.filter(({ type }) => type === 'RECORD').map(({ record }) => record?.id),
      activated: messages.filter(({ type }) => type === 'ACTIVATE_VERSION').length,
    }
  }
}

test('lista por deslocamento: a página vazia depois da primeira é pedida de novo, com o total mantido ou zerado', async () => {
  const round = await salesRounds()
  for (const total of [undefined, 0]) {
    const run = await round(total === undefined ? { times: 1 } : { times: 1, total })
    assert.equal(run.failed, null, `total ${total}`)
    assert.equal(new Set(run.ids).size, 120)
    assert.deepEqual(run.offsets, [0, SELLER_PAGE, SELLER_PAGE, 100])
    assert.equal(run.activated, 1)
  }
})

test('lista por deslocamento vazia de vez: falha, solta o lugar guardado, e a rodada seguinte lê tudo', async () => {
  const round = await salesRounds()
  const down = await round({ times: Number.POSITIVE_INFINITY })
  assert.partialDeepStrictEqual(down.failed, {
    code: 'COPY_SOURCE_UNREACHABLE',
    system: { code: 'PAGE_MISSING' },
  })
  assert.equal(down.activated, 0)
  assert.equal(down.saved, undefined)
  const next = await round()
  assert.equal(next.failed, null)
  assert.equal(next.offsets[0], 0)
  assert.equal(new Set(next.ids).size, 120)
  assert.equal(next.activated, 1)
})

test('lista por deslocamento sem linha nenhuma termina bem; vazia na primeira página com total, não', async () => {
  const round = await salesRounds()
  const none = await round({ times: 1, total: 0, from: 0 })
  assert.deepEqual([none.failed, none.ids, none.activated], [null, [], 1])
  const missing = await round({ times: Number.POSITIVE_INFINITY, from: 0 })
  assert.partialDeepStrictEqual(missing.failed, { system: { code: 'PAGE_MISSING' } })
  assert.equal(missing.activated, 0)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { childFilters, defineConnector, requestOf, SourceTable } from '@conexus/connector-sdk'
import { sendTo, tableReachOf } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import type { TableDeclaration } from '../index.ts'
import { sankhyaFake } from '../testing.ts'
import { contarPedidosLigados, pedidosLigados } from './copy-children.ts'
import { lerTabela } from './copy-reads.ts'
import { sankhya } from './definition.ts'

const SINCE = '2026-11-01'
const ACCOUNT = { ref: null }
const Cell = z.object({ requestBody: z.object({ sql: z.string() }) })

function tableOf(name: string): TableDeclaration {
  return sankhya.tables?.declared.find((table) => table.name === name) ?? assert.fail(name)
}

/** The items of orders, each invoiced once on 20 November; the double's answers, and what was asked. */
async function invoicedDouble(orders: number) {
  const fake = sankhyaFake()
  const reach = await tableReachOf(sankhya, fake)
  const asked: string[] = []
  const send = sendTo(sankhya, fake)
  const counting: typeof send = (request, a) => {
    asked.push(Cell.parse(request.body).requestBody.sql)
    return send(request, a)
  }
  const notes = await send(
    {
      method: 'POST',
      path: '/gateway/v1/mge/service.sbr',
      query: { serviceName: 'DbExplorerSP.executeQuery', outputType: 'json' },
      body: {
        serviceName: 'DbExplorerSP.executeQuery',
        requestBody: { sql: `SELECT NUNOTA FROM TGFCAB ORDER BY NUNOTA LIMIT ${orders}` },
      },
    },
    { token: await tokenOf(reach), signal: reach.signal },
  )
  const rows = z
    .object({ responseBody: z.object({ rows: z.array(z.tuple([z.coerce.string()])) }) })
    .parse('body' in notes ? notes.body : null).responseBody.rows
  const keys = rows.map(([key]) => key)
  for (const [at, key] of keys.entries())
    await fake.handle(
      new Request(`http://double/__teste/faturar/${key}`, {
        method: 'POST',
        body: JSON.stringify({ nunota: 900_001 + at, dtalter: '2026-11-20 10:00:00' }),
      }),
    )
  return { fake, reach: { ...reach, send: counting }, keys, asked }
}

async function tokenOf(reach: Awaited<ReturnType<typeof tableReachOf>>): Promise<string> {
  const token = await reach.session.token(reach.signal)
  return typeof token === 'string' ? token : assert.fail()
}

/** The Sankhya with pages of two parents and filters of two. */
function narrow() {
  const tables = sankhya.tables ?? assert.fail()
  const readTable = tables.readTable ?? assert.fail()
  const page = { ...readTable.page, rows: 2 }
  const connector = defineConnector({
    ...sankhya,
    tables: { ...tables, readTable: { ...readTable, page, keys: 2 } },
  })
  return { connector, table: tableOf('notas_itens') }
}

test('o pedido e os itens dele são relidos pela nota que veio dele, e nenhuma outra tabela', () => {
  const children = (sankhya.tables?.declared ?? [])
    .filter(({ childOf }) => childOf !== undefined)
    .map(({ name, childOf }) => [name, childOf?.column])
  assert.deepEqual(children, [
    ['notas', 'NUNOTA'],
    ['notas_itens', 'NUNOTA'],
  ])
  assert.equal(sankhya.tables?.readTable?.keys, 1000)
})

test('as origens vêm em páginas, até a contagem fechar, e cada filtro leva só as que cabem nele', async () => {
  const { reach, keys, asked } = await invoicedDouble(5)
  const { connector, table } = narrow()

  const found = await childFilters({ ...reach, connector, table, since: SINCE, limited: null })

  assert.equal(found.kind, 'FILTERS')
  assert.deepEqual(found.kind === 'FILTERS' ? found.filters : [], [
    { kind: 'KEYS', columns: ['NUNOTA'], values: keys.slice(0, 2).map((key) => [key]) },
    { kind: 'KEYS', columns: ['NUNOTA'], values: keys.slice(2, 4).map((key) => [key]) },
    { kind: 'KEYS', columns: ['NUNOTA'], values: keys.slice(4).map((key) => [key]) },
  ])
  assert.deepEqual(
    asked.map((sql) => sql.split(' ').slice(0, 2).join(' ')),
    ['SELECT DISTINCT', 'SELECT DISTINCT', 'SELECT DISTINCT', 'SELECT COUNT(DISTINCT'],
  )
})

test('a página vazia de origens que a contagem desmente não é o fim da leitura', async () => {
  const { reach } = await invoicedDouble(1)
  const send = reach.send
  const emptied: typeof send = async (request, a) => {
    const answered = await send(request, a)
    const { sql } = Cell.parse(request.body).requestBody
    if (!sql.startsWith('SELECT DISTINCT') || !('body' in answered)) return answered
    const body = z.looseObject({ responseBody: z.looseObject({}) }).parse(answered.body)
    return { ...answered, body: { ...body, responseBody: { ...body.responseBody, rows: [] } } }
  }

  const found = await childFilters({
    ...reach,
    send: emptied,
    table: tableOf('notas'),
    since: SINCE,
    limited: null,
  })

  assert.equal(found.kind === 'FAILED' ? found.system?.code : found.kind, 'PAGE_MISSING')
})

test('a nota alterada antes do ponto não traz a origem dela', async () => {
  const { reach } = await invoicedDouble(2)

  const found = await childFilters({
    ...reach,
    table: tableOf('notas'),
    since: '2026-11-20T10:00:01',
    limited: null,
  })

  assert.deepEqual(found, { kind: 'FILTERS', filters: [] })
})

test('o momento, a última origem e cada pai entram no SQL só como data e número', () => {
  assert.throws(
    () =>
      requestOf(
        pedidosLigados,
        { since: "2026-11-01' OR '1'='1", after: null, limit: 1 },
        ACCOUNT,
        new Date(),
      ),
    /Not a date/,
  )
  assert.throws(
    () => requestOf(contarPedidosLigados, { since: SINCE, after: '1 OR 1=1' }, ACCOUNT, new Date()),
    /Not a number/,
  )
  assert.throws(
    () =>
      requestOf(
        lerTabela,
        {
          table: SourceTable.parse('TSIEMP'),
          columns: [{ name: 'CODEMP', type: 'bigint' }],
          key: ['CODEMP'],
          filter: { kind: 'KEYS', columns: ['CODEMP'], values: [['1) OR (1=1']] },
          after: null,
          limit: 1,
        },
        ACCOUNT,
        new Date(),
      ),
    /Not a number/,
  )
})

test('a chave composta pede a última coluna sob cada valor das anteriores', () => {
  const columns = ['CODEMP', 'NUNOTA'] as const
  const request = requestOf(
    lerTabela,
    {
      table: SourceTable.parse('TGFCAB'),
      columns: columns.map((name) => ({ name, type: 'bigint' as const })),
      key: [...columns],
      filter: {
        kind: 'KEYS',
        columns: [...columns],
        values: [
          ['1', '10'],
          ['2', '20'],
          ['1', '11'],
        ],
        since: { column: 'NUNOTA', after: '5' },
      },
      after: null,
      limit: 1,
    },
    ACCOUNT,
    new Date(),
  )

  assert.ok(
    Cell.parse(request.body).requestBody.sql.includes(
      'WHERE ((T.CODEMP = 1 AND T.NUNOTA IN (10, 11)) OR (T.CODEMP = 2 AND T.NUNOTA IN (20))) AND T.NUNOTA >= 5',
    ),
  )
})

test('a nota ligada a ela mesma não é origem de ninguém, e a de duas notas vem uma vez só', async () => {
  const { reach, keys } = await invoicedDouble(0)
  assert.deepEqual(keys, [])
  const all = { ...reach, table: tableOf('notas'), since: '2026-01-01', limited: null }
  assert.deepEqual(await childFilters(all), { kind: 'FILTERS', filters: [] })

  const twice = await invoicedDouble(1)
  const [order] = twice.keys
  await twice.fake.handle(
    new Request(`http://double/__teste/faturar/${order}`, {
      method: 'POST',
      body: JSON.stringify({ nunota: 900_100, dtalter: '2026-11-21 10:00:00' }),
    }),
  )
  assert.deepEqual(await childFilters({ ...all, ...twice.reach }), {
    kind: 'FILTERS',
    filters: [{ kind: 'KEYS', columns: ['NUNOTA'], values: [[order ?? '']] }],
  })
})

test('a fonte que devolve de novo a última origem pedida para a leitura', {
  timeout: 20_000,
}, async () => {
  const { reach } = await invoicedDouble(2)
  const { connector, table } = narrow()
  const send = reach.send
  let first: unknown
  const stuck: typeof send = async (request, a) => {
    const answered = await send(request, a)
    const { sql } = Cell.parse(request.body).requestBody
    if (!sql.startsWith('SELECT DISTINCT')) return answered
    first ??= answered
    return z.custom<typeof answered>().parse(first)
  }

  const found = await childFilters({
    ...reach,
    send: stuck,
    connector,
    table,
    since: SINCE,
    limited: null,
  })

  assert.equal(found.kind === 'FAILED' ? found.code : found.kind, 'COPY_SOURCE_UNREADABLE')
})

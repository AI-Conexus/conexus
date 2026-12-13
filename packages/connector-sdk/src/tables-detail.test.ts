import assert from 'node:assert/strict'
import { test } from 'node:test'
import type {
  Connector,
  TableColumn,
  TableDeclaration,
  TablePosition,
} from '@conexus/connector-sdk'
import { readTablePage } from '@conexus/connector-sdk'
import { tableReachOf } from '@conexus/connector-sdk/testing'
import { OPERATION_PAGE_BYTES } from './tables.ts'
import { armazemFake } from './test-connector-fake.ts'
import {
  RECEIPT_DETAIL as DETAIL,
  withReceipts as receipts,
  recibo,
  withReceiptLines,
} from './test-connector-recibos.ts'

const COLUMNS: readonly TableColumn[] = [
  { name: 'id', type: 'text', description: null },
  { name: 'valor', type: 'numeric', description: null },
  { name: 'emitido', type: 'timestamp', description: null },
]

function tableOf(connector: Connector): TableDeclaration {
  return connector.tables?.declared.find(({ name }) => name === 'recibos') ?? assert.fail()
}

async function firstPage(
  fake = armazemFake(),
  connector = receipts(),
  after: TablePosition | null = null,
) {
  return readTablePage({
    ...(await tableReachOf(connector, fake)),
    table: tableOf(connector),
    columns: COLUMNS,
    filter: { kind: 'ALL' },
    after,
  })
}

/** The page asked again from where the first one ended, as the tap asks it next. */
async function resumed(fake = armazemFake(), connector = receipts()) {
  const first = await firstPage(fake, connector)
  if (first.kind !== 'PAGE' || first.next === null) return assert.fail('the first page ends early')
  return { first, again: await firstPage(fake, connector, first.next) }
}

test('uma linha por chave: a lista dá a e b, e a página traz as colunas do detalhe de cada uma', async () => {
  assert.deepEqual(await firstPage(), {
    kind: 'PAGE',
    rows: [
      { id: 'a', valor: '10.50', emitido: '2026-01-02T10:00:00.000Z' },
      { id: 'b', valor: '7.00', emitido: '2026-01-03T11:00:00.000Z' },
    ],
    next: null,
  })
})

test('a chave sumiu: o detalhe de b responde 404, e a página traz a e segue', async () => {
  const fake = armazemFake()
  fake.switches.receiptStatus.b = 404
  assert.deepEqual(await firstPage(fake), {
    kind: 'PAGE',
    rows: [{ id: 'a', valor: '10.50', emitido: '2026-01-02T10:00:00.000Z' }],
    next: null,
  })
})

test('o detalhe fora: um 503 na primeira chave fecha a página no lugar dela, e pedida de novo de lá ela para sem pedir página menor', async () => {
  const fake = armazemFake()
  fake.switches.receiptStatus.a = 503
  const { first, again } = await resumed(fake)
  assert.deepEqual(first, {
    kind: 'PAGE',
    rows: [],
    next: { kind: 'DETAIL', keys: ['a', 'b'], within: null, list: null, rows: 50, waitMs: null },
  })
  assert.partialDeepStrictEqual(again, {
    kind: 'FAILED',
    code: 'COPY_SOURCE_UNREACHABLE',
    system: { status: 503 },
    smaller: false,
    rows: 50,
  })
  const refused = armazemFake()
  refused.switches.receiptStatus.a = 403
  assert.partialDeepStrictEqual((await resumed(refused)).again, {
    kind: 'FAILED',
    code: 'COPY_SOURCE_REFUSED',
    system: { status: 403 },
  })
})

test('um 429 na segunda chave não relê a lista nem a primeira chave: a página para na chave, e só ela se pede de novo', async () => {
  const fake = armazemFake()
  const calls: string[] = []
  let busy = 1
  const counted = {
    ...fake,
    handle: (request: Request) => {
      const { pathname } = new URL(request.url)
      if (pathname.startsWith('/recibos')) calls.push(pathname)
      if (pathname === '/recibos/b' && busy > 0) {
        busy -= 1
        return Promise.resolve(
          Response.json({ code: 'BUSY', message: 'x', details: 'y' }, { status: 429 }),
        )
      }
      return fake.handle(request)
    },
  }
  const connector = receipts()
  const reach = await tableReachOf(connector, counted)
  const rows: unknown[] = []
  let after: TablePosition | null = null
  for (let asks = 0; asks < 10; asks++) {
    const page = await readTablePage({
      ...reach,
      table: tableOf(connector),
      columns: COLUMNS,
      filter: { kind: 'ALL' },
      after,
    })
    // As the tap's tries: a failed page is asked again from the same place.
    if (page.kind === 'FAILED') continue
    rows.push(...page.rows)
    if (page.next === null) break
    after = page.next
  }
  assert.deepEqual(
    rows.map((row) => Object(row).id),
    ['a', 'b'],
  )
  assert.deepEqual(calls, ['/recibos', '/recibos/a', '/recibos/b', '/recibos/b'])
})

test('uma linha da lista sem o campo da chave não se lê', async () => {
  const connector = receipts({ ...DETAIL, field: 'codigo' })
  assert.partialDeepStrictEqual(
    await readTablePage({
      ...(await tableReachOf(connector, armazemFake())),
      table: tableOf(connector),
      columns: [{ name: 'id', type: 'text', description: null }],
      filter: { kind: 'ALL' },
      after: null,
    }),
    { kind: 'FAILED', code: 'COPY_SOURCE_UNREADABLE' },
  )
})

test('um detalhe que não responde uma linha só não se lê', async () => {
  for (const linhas of [[], [{ id: 'a' }, { id: 'a' }]]) {
    const connector = receipts({
      ...DETAIL,
      operation: { ...recibo, answer: () => ({ kind: 'OK', value: { linhas, temMais: false } }) },
    })
    assert.partialDeepStrictEqual(
      (await resumed(armazemFake(), connector)).again,
      { kind: 'FAILED', code: 'COPY_SOURCE_UNREADABLE' },
      `${linhas.length} linhas`,
    )
  }
})

test('a declaração recusa o detalhe cuja entrada não é do detalhe', () => {
  assert.throws(
    () => receipts({ ...DETAIL, input: 'codigo' }),
    /recibos reads each key by recibo, whose input lacks codigo/,
  )
})

/** Every page of a table from its start, each failed page asked again from the same place, as the tap's tries; with the calls the double saw. */
async function walked(
  connector: Connector,
  failOnce: (path: string) => boolean,
  fake = armazemFake(),
) {
  const calls: string[] = []
  const failed = new Set<string>()
  const counted = {
    ...fake,
    handle: (request: Request) => {
      const url = new URL(request.url)
      const call = `${url.pathname}${url.searchParams.has('offset') ? `@${url.searchParams.get('offset')}` : ''}`
      if (url.pathname.startsWith('/recibos')) calls.push(call)
      if (failOnce(call) && !failed.has(call)) {
        failed.add(call)
        return Promise.resolve(
          Response.json({ code: 'BUSY', message: 'x', details: 'y' }, { status: 429 }),
        )
      }
      return fake.handle(request)
    },
  }
  const table = connector.tables?.declared.find(({ name }) => name === 'linhas') ?? assert.fail()
  const reach = await tableReachOf(connector, counted)
  const columns: readonly TableColumn[] = [
    { name: 'item', type: 'text', description: null },
    { name: 'qtd', type: 'bigint', description: null },
    { name: 'nota', type: 'text', description: null },
  ]
  const rows: string[] = []
  const bytes: number[] = []
  let after: TablePosition | null = null
  for (let asks = 0; asks < 200; asks++) {
    const page = await readTablePage({ ...reach, table, columns, filter: { kind: 'ALL' }, after })
    if (page.kind === 'FAILED') continue
    rows.push(...page.rows.map((row) => `${row.item}:${row.qtd}`))
    bytes.push(Buffer.byteLength(JSON.stringify(page.rows)))
    if (page.next === null) return { rows, calls, bytes }
    after = page.next
  }
  return assert.fail('the walk never ends')
}

test('uma lista por chave: o detalhe que declara sua lista traz as linhas de cada chave, página a página', async () => {
  const { rows, calls } = await walked(withReceiptLines(), () => false)
  assert.deepEqual(rows, ['a1:1', 'a2:2', 'a3:3', 'b1:4', 'b2:5'])
  assert.deepEqual(calls, [
    '/recibos@0',
    '/recibos/a/linhas@0',
    '/recibos/a/linhas@2',
    '/recibos/b/linhas@0',
  ])
})

test('um 429 na segunda página da lista de uma chave pede de novo só essa página, sem a lista nem a primeira página', async () => {
  const { rows, calls } = await walked(withReceiptLines(), (call) => call === '/recibos/a/linhas@2')
  assert.deepEqual(rows, ['a1:1', 'a2:2', 'a3:3', 'b1:4', 'b2:5'])
  assert.deepEqual(calls, [
    '/recibos@0',
    '/recibos/a/linhas@0',
    '/recibos/a/linhas@2',
    '/recibos/a/linhas@2',
    '/recibos/b/linhas@0',
  ])
})

test('retomada dentro da lista de uma chave: a chave seguinte começa do começo da sua, mesmo depois de um 429', async () => {
  const { rows, calls } = await walked(withReceiptLines(), (call) => call === '/recibos/b/linhas@0')
  assert.deepEqual(rows, ['a1:1', 'a2:2', 'a3:3', 'b1:4', 'b2:5'])
  assert.deepEqual(calls, [
    '/recibos@0',
    '/recibos/a/linhas@0',
    '/recibos/a/linhas@2',
    '/recibos/b/linhas@0',
    '/recibos/b/linhas@0',
  ])
})

test('a página de uma lista por chave fica no teto de bytes: a lista seguinte pede chaves pela largura de cada chave, não de cada linha', async () => {
  const fake = armazemFake()
  fake.switches.receiptLines = { keys: 100, note: 100_000 }
  const { rows, bytes } = await walked(withReceiptLines(), () => false, fake)
  assert.equal(rows.length, 200)
  // A page ends at the key whose rows reach its bytes, so it passes them by one key at most: two lines.
  const key = 2 * 100_000 + 200
  for (const [at, size] of bytes.entries())
    assert.ok(size < OPERATION_PAGE_BYTES + key, `page ${at}: ${size} bytes`)
  assert.ok(bytes.length > 2, 'the first page, of the most keys a list page asks, is cut too')
})

test('o detalhe pula só o que declara em skips: 403 declarado pula a chave, e a declaração recusa pular uma espera ou uma queda', async () => {
  const fake = armazemFake()
  fake.switches.receiptStatus.b = 403
  assert.deepEqual(await firstPage(fake, receipts({ ...DETAIL, skips: [403] })), {
    kind: 'PAGE',
    rows: [{ id: 'a', valor: '10.50', emitido: '2026-01-02T10:00:00.000Z' }],
    next: null,
  })
  for (const status of [429, 503, 200])
    assert.throws(
      () => receipts({ ...DETAIL, skips: [status] }),
      /skips a key on \d+, which is no refusal/,
      `${status}`,
    )
})

test('o ritmo espera antes de a sessão dar a chave, e a espera acaba com o sinal da leitura', async () => {
  const connector = receipts()
  const reach = await tableReachOf(connector, armazemFake())
  const order: string[] = []
  const session: typeof reach.session = {
    ...reach.session,
    call(work, signal) {
      order.push('key')
      return reach.session.call(work, signal)
    },
  }
  let seen: AbortSignal | undefined
  async function pace(_cost: number, signal: AbortSignal) {
    order.push('pace')
    seen = signal
  }
  const signal = new AbortController().signal
  await readTablePage({
    ...reach,
    session,
    pace,
    signal,
    table: tableOf(connector),
    columns: COLUMNS,
    filter: { kind: 'ALL' },
    after: null,
  })
  assert.deepEqual(order.slice(0, 2), ['pace', 'key'])
  assert.equal(seen, signal)
})

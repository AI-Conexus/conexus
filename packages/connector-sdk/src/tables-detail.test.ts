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
    skipped: [],
  })
})

test('a chave sumiu: o detalhe de b responde 404, e a página traz a e segue', async () => {
  const fake = armazemFake()
  fake.switches.receiptStatus.b = 404
  assert.deepEqual(await firstPage(fake), {
    kind: 'PAGE',
    rows: [{ id: 'a', valor: '10.50', emitido: '2026-01-02T10:00:00.000Z' }],
    next: null,
    skipped: [{ status: 404 }],
  })
})

test('o detalhe fora: um 503 na primeira chave fecha a página no lugar dela, e pedida de novo de lá ela para sem pedir página menor', async () => {
  const fake = armazemFake()
  fake.switches.receiptStatus.a = 503
  const { first, again } = await resumed(fake)
  assert.deepEqual(first, {
    kind: 'PAGE',
    rows: [],
    next: {
      kind: 'DETAIL',
      keys: ['a', 'b'],
      within: null,
      list: null,
      rows: 50,
      failed: {
        code: 'COPY_SOURCE_UNREACHABLE',
        system: { status: 503, code: 'RECEIPT_REFUSED', message: 'Recusado. Pelo dublê.' },
        waitMs: null,
      },
    },
    skipped: [],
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

test('o detalhe pula só o que declara em skips: 403 declarado pula a chave, e a declaração recusa pular uma espera ou uma queda', async () => {
  const fake = armazemFake()
  fake.switches.receiptStatus.b = 403
  assert.deepEqual(await firstPage(fake, receipts({ ...DETAIL, skips: [403] })), {
    kind: 'PAGE',
    rows: [{ id: 'a', valor: '10.50', emitido: '2026-01-02T10:00:00.000Z' }],
    next: null,
    skipped: [{ status: 403 }],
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

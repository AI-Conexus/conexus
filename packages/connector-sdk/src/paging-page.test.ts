// A table over a PAGE read: each page by its number until the total, a smaller page that keeps the place.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TableDeclaration } from '@conexus/connector-sdk'
import { defineOperation, defineTables, get, Rows, readTablePage } from '@conexus/connector-sdk'
import { tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { z } from 'zod'
import { pageSizeOf } from './tables-operation.ts'
import { armazem } from './test-connector.ts'
import { armazemFake } from './test-connector-fake.ts'

const [table] = defineTables({
  declared: [
    {
      name: 'parcelas',
      label: { 'pt-BR': 'Parcelas', en: 'Installments' },
      description: { 'pt-BR': 'As parcelas.', en: 'The installments.' },
      group: 'vendas',
      source: { kind: 'OPERATION', operation: 'parcelas', input: {} },
      key: ['id'],
      mode: { kind: 'FULL' },
      deletes: { kind: 'WHOLE_READ' },
      history: false,
      columns: {
        kind: 'DECLARED',
        columns: [{ name: 'id', type: 'bigint', description: null, path: 'id' }],
      },
    },
  ],
}).declared
const PARCELAS: TableDeclaration = table ?? assert.fail()
const Row = z.record(z.string(), z.unknown())
const COLUMNS = [{ name: 'id', type: 'bigint', description: null }] as const

function ids(rows: readonly Readonly<Record<string, string | null>>[]) {
  return rows.map((row) => Number(row.id))
}

test('a PAGE read asks each page by its number at the largest size, until the total', async () => {
  const fake = armazemFake()
  const rows = await walkTable(await tableReachOf(armazem, fake), PARCELAS)
  assert.deepEqual(
    ids(rows),
    Array.from({ length: 45 }, (_, at) => at + 1),
  )
  assert.deepEqual(fake.numbered(), ['?pagina=1&tamanho=50'])
})

test('after a 5xx, a smaller accepted size keeps the place, and no size outside the list is asked', async () => {
  const fake = armazemFake()
  fake.switches.failAbove = 20
  const reach = await tableReachOf(armazem, fake)
  const ask = { ...reach, table: PARCELAS, columns: COLUMNS, filter: { kind: 'ALL' } as const }
  const failed = await readTablePage({ ...ask, after: null })
  assert.partialDeepStrictEqual(failed, { kind: 'FAILED', smaller: true, rows: 50 })
  const first = await readTablePage({ ...ask, after: null, ceiling: 25 })
  assert.equal(first.kind, 'PAGE')
  assert.deepEqual(first.kind === 'PAGE' ? first.next : null, {
    kind: 'PAGE',
    offset: 20,
    rows: 25,
  })
  const second = await readTablePage({ ...ask, after: { kind: 'PAGE', offset: 20, rows: 20 } })
  assert.deepEqual(
    second.kind === 'PAGE' ? ids(second.rows) : [],
    Array.from({ length: 20 }, (_, at) => at + 21),
  )
  assert.deepEqual(fake.numbered(), [
    '?pagina=1&tamanho=50',
    '?pagina=1&tamanho=20',
    '?pagina=2&tamanho=20',
  ])
})

test('the size lands on the place: a page of 20 after 10 rows asks 10', () => {
  assert.equal(pageSizeOf([10, 20, 50], 10, 50), 10)
  assert.equal(pageSizeOf([10, 20, 50], 40, 50), 20)
  assert.equal(pageSizeOf([10, 20, 50], 100, 50), 50)
  assert.equal(pageSizeOf([10, 20, 50], 0, 5), 10)
})

test('an empty page short of the total is a page missing, asked again, never the end', async () => {
  const fake = armazemFake()
  fake.switches.thirdIsEmpty = true
  const reach = await tableReachOf(armazem, fake)
  const read = await readTablePage({
    ...reach,
    table: PARCELAS,
    columns: COLUMNS,
    filter: { kind: 'ALL' },
    after: { kind: 'PAGE', offset: 20, rows: 10 },
  })
  assert.partialDeepStrictEqual(read, {
    kind: 'FAILED',
    code: 'COPY_SOURCE_UNREACHABLE',
    system: { code: 'PAGE_MISSING' },
  })
})

test('a PAGE read that answers no total cannot end, so it does not read', async () => {
  const uncounted = defineOperation({
    id: 'parcelas',
    class: 'read',
    subject: 'vendas',
    idempotent: true,
    summary: { 'pt-BR': 'Parcelas sem total.', en: 'Installments with no total.' },
    label: { 'pt-BR': 'Parcelas', en: 'Installments' },
    input: z.object({ pagina: z.int().optional(), tamanho: z.int().optional() }),
    output: Rows,
    list: {
      paging: { kind: 'PAGE', page: 'pagina', size: 'tamanho', sizes: [10, 20, 50] },
      changed: null,
    },
    probe: () => ({}),
    request: (input) => get('/parcelas', input),
    answer: (answer) => ({
      kind: 'OK',
      value: {
        linhas: z.looseObject({ itens: z.array(Row) }).parse(answer.body).itens,
        temMais: null,
      },
    }),
  })
  const others = armazem.operations.filter(({ id }) => id !== 'parcelas')
  const connector = { ...armazem, operations: [...others, uncounted] }
  const reach = await tableReachOf(connector, armazemFake())
  const read = await readTablePage({
    ...reach,
    table: PARCELAS,
    columns: COLUMNS,
    filter: { kind: 'ALL' },
    after: null,
  })
  assert.partialDeepStrictEqual(read, { kind: 'FAILED', code: 'COPY_SOURCE_UNREADABLE' })
})

test('a PAGE read declares its sizes smallest first', () => {
  function declared(sizes: number[]) {
    return defineOperation({
      id: 'paginas',
      class: 'read',
      subject: 'vendas',
      idempotent: true,
      summary: { 'pt-BR': 'Páginas.', en: 'Pages.' },
      label: { 'pt-BR': 'Páginas', en: 'Pages' },
      input: z.object({ pagina: z.int().optional(), tamanho: z.int().optional() }),
      output: Rows,
      list: { paging: { kind: 'PAGE', page: 'pagina', size: 'tamanho', sizes }, changed: null },
      probe: () => ({}),
      request: () => get('/paginas'),
      answer: () => ({ kind: 'OK', value: { linhas: [], temMais: null } }),
    })
  }
  assert.throws(() => declared([]), /no page sizes/)
  assert.throws(() => declared([50, 10]), /no page sizes/)
  assert.doesNotThrow(() => declared([10, 50]))
})

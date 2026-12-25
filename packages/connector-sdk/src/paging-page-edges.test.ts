// The edges of a PAGE read: a total a page lands on exactly, a declaration that fixes the page, the rows a failure reports, a conformance with no total.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineConnector, defineTables, readTablePage } from '@conexus/connector-sdk'
import { assertListsWalk, tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { armazem } from './test-connector.ts'
import { armazemFake } from './test-connector-fake.ts'
import { uncounted } from './test-connector-page.ts'

function installments(input: Readonly<Record<string, number>> = {}) {
  const [table] = defineTables({
    declared: [
      {
        name: 'parcelas',
        label: { 'pt-BR': 'Parcelas', en: 'Installments' },
        description: { 'pt-BR': 'As parcelas.', en: 'The installments.' },
        group: 'vendas',
        source: { kind: 'OPERATION', operation: 'parcelas', input },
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
  return table ?? assert.fail()
}

test('a total the last page lands on exactly ends the read with no page after it', async () => {
  const fake = armazemFake()
  fake.switches.count = 50
  const rows = await walkTable(await tableReachOf(armazem, fake), installments())
  assert.equal(rows.length, 50)
  assert.deepEqual(fake.numbered(), ['?pagina=1&tamanho=50'])
})

test('a table may not fix the page or its size, which the paging fills', () => {
  const tables = defineTables({ declared: [installments({ pagina: 2 })] })
  assert.throws(() => defineConnector({ ...armazem, tables }), /fixes pagina/)
})

test('a failed page reports the size it asked, one the provider accepts, not the rows it wanted', async () => {
  const fake = armazemFake()
  fake.switches.failAbove = 10
  const reach = await tableReachOf(armazem, fake)
  const read = await readTablePage({
    ...reach,
    table: installments(),
    columns: [{ name: 'id', type: 'bigint', description: null }],
    filter: { kind: 'ALL' },
    after: null,
    ceiling: 25,
  })
  assert.partialDeepStrictEqual(read, { kind: 'FAILED', smaller: true, rows: 20 })
})

test('the conformance refuses a PAGE read whose answer reports no total', async () => {
  const others = armazem.operations.filter(({ id }) => id !== 'parcelas')
  const connector = { ...armazem, operations: [...others, uncounted] }
  await assert.rejects(assertListsWalk(connector, armazemFake()), /reports no total/)
})

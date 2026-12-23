// A detail that answers a list per key (#1670): the invented receipts, each with lines of its own
// read a page at a time.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector, TableColumn, TablePosition } from '@conexus/connector-sdk'
import { readTablePage } from '@conexus/connector-sdk'
import { tableReachOf } from '@conexus/connector-sdk/testing'
import { OPERATION_PAGE_BYTES } from './tables.ts'
import { armazemFake } from './test-connector-fake.ts'
import { withReceiptLines } from './test-connector-recibos.ts'

/** Every page of a table from its start, each failed page asked again from the same place, as the tap's tries; with the calls the double saw. */
async function walked(
  connector: Connector,
  failOnce: (path: string) => boolean,
  fake = armazemFake(),
) {
  const calls: string[] = []
  // the keys each list page asks
  const limits: number[] = []
  const failed = new Set<string>()
  const counted = {
    ...fake,
    handle: (request: Request) => {
      const url = new URL(request.url)
      if (url.pathname === '/recibos') limits.push(Number(url.searchParams.get('limit')))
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
    if (page.next === null) return { rows, calls, bytes, limits }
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
  const { rows, bytes, limits } = await walked(withReceiptLines(), () => false, fake)
  assert.equal(rows.length, 200)
  // A key of two 100 kB lines is 200 kB wide, so the second list page asks the five that fit.
  assert.deepEqual(limits.slice(0, 2), [50, 5])
  // A page ends at the key whose rows reach its bytes, so it passes them by one key at most: two lines.
  const key = 2 * 100_000 + 200
  for (const [at, size] of bytes.entries())
    assert.ok(size < OPERATION_PAGE_BYTES + key, `page ${at}: ${size} bytes`)
  assert.ok(bytes.length > 2, 'the first page, of the most keys a list page asks, is cut too')
})

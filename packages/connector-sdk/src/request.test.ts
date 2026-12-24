// A system whose API has more than one origin: a request names one of the declared ones in `to`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector, ProviderRequest } from '@conexus/connector-sdk'
import {
  continued,
  defineConnector,
  defineOperation,
  defineTables,
  get,
  post,
  toRequest,
} from '@conexus/connector-sdk'
import { tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { armazem } from './test-connector.ts'
import { armazemFake } from './test-connector-fake.ts'
import { lancamentos } from './test-connector-link.ts'

const SHEETS = 'https://planilhas.armazem.test'

const two = defineConnector({ ...armazem, origins: { planilhas: SHEETS } })

function urlOf(connector: Connector, request: ProviderRequest, double?: string): string {
  return toRequest(connector, request, 'chave', double).url
}

test('a request goes to the origin it names, and to the connector’s own without a name', () => {
  assert.equal(urlOf(two, { ...get('/x', { a: 1 }), to: 'planilhas' }), `${SHEETS}/x?a=1`)
  assert.equal(urlOf(two, { ...post('/x', {}), to: 'planilhas' }), `${SHEETS}/x`)
  assert.equal(urlOf(two, get('/x')), `${armazem.origin}/x`)
})

test('an origin the connector does not declare is refused before anything is sent, on a double too', () => {
  for (const to of ['outra', 'constructor', '']) {
    assert.throws(() => urlOf(two, { ...get('/x'), to }), /Request origin refused/, to)
    assert.throws(() => urlOf(armazem, { ...get('/x'), to }, 'http://127.0.0.1:1'), /refused/, to)
  }
})

test('a double stands for every origin of the connector', () => {
  assert.equal(
    urlOf(two, { ...get('/x'), to: 'planilhas' }, 'http://127.0.0.1:1'),
    'http://127.0.0.1:1/x',
  )
})

test('a next page is followed on the origin of the request that asked it, and on no other', () => {
  const asked = { ...get('/x'), to: 'planilhas' }
  assert.equal(urlOf(two, continued(asked, `${SHEETS}/x?marca=2`)), `${SHEETS}/x?marca=2`)
  assert.throws(
    () => urlOf(two, continued(asked, `${armazem.origin}/x?marca=2`)),
    /continuation refused/,
  )
})

test('a table read by a link on a second origin walks every page there', async () => {
  const elsewhere = defineOperation({
    ...lancamentos,
    request: (input, ...rest) => ({ ...lancamentos.request(input, ...rest), to: 'planilhas' }),
  })
  const connector = defineConnector({
    ...two,
    operations: two.operations.map((one) => (one.id === elsewhere.id ? elsewhere : one)),
  })
  const [table] = defineTables({
    declared: [
      {
        name: 'lancamentos',
        label: { 'pt-BR': 'Lançamentos', en: 'Entries' },
        description: { 'pt-BR': 'Os lançamentos.', en: 'The entries.' },
        group: 'vendas',
        source: { kind: 'OPERATION', operation: 'lancamentos', input: {} },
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
  const fake = armazemFake()
  // The provider's own next link, on the origin that answered.
  fake.switches.linkOrigin = SHEETS
  const rows = await walkTable(await tableReachOf(connector, fake), table ?? assert.fail())
  assert.equal(rows.length, 25)
})

test('an origin that is not a bare https origin is refused when the connector is defined', () => {
  for (const planilhas of ['http://x.test', 'https://x.test/path', 'https://x.test/'] as const)
    assert.throws(() =>
      defineConnector({ ...armazem, origins: { planilhas: planilhas as `https://${string}` } }),
    )
})

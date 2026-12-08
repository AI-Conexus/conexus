import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector, TableDeclaration } from '@conexus/connector-sdk'
import {
  defineConnector,
  discoverTables,
  readTablePage,
  startDateLimits,
} from '@conexus/connector-sdk'
import { tableReachOf } from '@conexus/connector-sdk/testing'
import { armazem } from './test-connector.ts'
import { armazemFake } from './test-connector-fake.ts'

function tableOf(connector: Connector, name: string): TableDeclaration {
  return connector.tables?.declared.find((table) => table.name === name) ?? assert.fail(name)
}

test('a página cheia cuja última linha tem a chave nula, ou uma linha com outro número de células, não se lê', async () => {
  const tables = armazem.tables ?? assert.fail()
  const readTable = tables.readTable ?? assert.fail()
  function answering(rows: (string | null)[][]): Connector {
    return defineConnector({
      ...armazem,
      tables: {
        ...tables,
        readTable: {
          operation: { ...readTable.operation, answer: () => ({ kind: 'OK', value: { rows } }) },
          page: { rows: 2, bytes: 1_048_576 },
          count: readTable.count,
        },
      },
    })
  }
  const columns = [{ name: 'NUNOTA', type: 'bigint', description: null } as const]
  async function read(rows: (string | null)[][]) {
    const connector = answering(rows)
    return readTablePage({
      ...(await tableReachOf(connector, armazemFake())),
      table: tableOf(connector, 'notas'),
      columns,
      filter: { kind: 'ALL' },
      after: null,
    })
  }
  assert.equal((await read([['1'], ['2']])).kind, 'PAGE')
  assert.partialDeepStrictEqual(await read([['1'], [null]]), {
    kind: 'FAILED',
    code: 'COPY_SOURCE_UNREADABLE',
  })
  assert.partialDeepStrictEqual(await read([['1', 'x']]), {
    kind: 'FAILED',
    code: 'COPY_SOURCE_UNREADABLE',
  })
})

test('a página cuja chave volta atrás é recusada: texto por bytes, número por valor; o que a fonte ordena a seu modo passa', async () => {
  const tables = armazem.tables ?? assert.fail()
  const readTable = tables.readTable ?? assert.fail()
  async function read(
    type: 'text' | 'bigint',
    cells: (string | null)[],
    after: string | null = null,
  ) {
    const rows = cells.map((cell) => [cell])
    const connector = defineConnector({
      ...armazem,
      tables: {
        ...tables,
        readTable: {
          operation: { ...readTable.operation, answer: () => ({ kind: 'OK', value: { rows } }) },
          page: { rows: cells.length, bytes: 1_048_576 },
          count: readTable.count,
        },
      },
    })
    return readTablePage({
      ...(await tableReachOf(connector, armazemFake())),
      table: tableOf(connector, 'notas'),
      columns: [{ name: 'NUNOTA', type, description: null }],
      filter: { kind: 'ALL' },
      after: after === null ? null : { kind: 'KEY', after: [after], rows: cells.length },
    })
  }
  const outOfOrder = {
    kind: 'FAILED',
    code: 'COPY_SOURCE_UNREADABLE',
    system: { status: 200, code: 'PAGE_OUT_OF_ORDER' },
  }
  assert.partialDeepStrictEqual(await read('text', ['KG', 'kg', 'LT']), outOfOrder)
  assert.partialDeepStrictEqual(await read('text', ['CXA', 'CX']), outOfOrder)
  assert.partialDeepStrictEqual(await read('bigint', ['10', '9']), outOfOrder)
  assert.partialDeepStrictEqual(await read('text', ['KG', 'LT'], 'kg'), outOfOrder)
  assert.equal((await read('text', ['KG', 'LT', 'kg'])).kind, 'PAGE')
  assert.equal((await read('text', ['€', 'É'])).kind, 'PAGE')
  assert.equal((await read('text', ['CX', 'CX', 'CXA'])).kind, 'PAGE')
  assert.equal((await read('text', ['UN', null, 'KG', 'LT'])).kind, 'PAGE')
  assert.equal((await read('bigint', ['9', '10'])).kind, 'PAGE')
})

test('o que a data limita: só a tabela de movimento e a de janela; o cadastro e a inteira nunca', () => {
  assert.equal(startDateLimits({ kind: 'CHANGED', column: 'DTALTER', registry: false }), true)
  assert.equal(startDateLimits({ kind: 'CHANGED', column: 'DTALTER', registry: true }), false)
  assert.equal(startDateLimits({ kind: 'WINDOW', column: 'DTREF', step: 'MONTH', reread: 2 }), true)
  assert.equal(startDateLimits({ kind: 'FULL' }), false)
})

test('a descoberta recusada diz por quê: a tabela sem colunas leva o código da fonte, e a ausente do dicionário não leva nenhum', async () => {
  const fake = armazemFake()
  const reach = await tableReachOf(armazem, fake)
  fake.switches.refuseReads = true
  const found = await discoverTables(reach)
  const notas = found.find(({ declaration }) => declaration.name === 'notas')
  assert.equal(notas?.columns, null)
  assert.partialDeepStrictEqual(notas?.failed, { kind: 'FAILED', code: 'COPY_SOURCE_REFUSED' })
  const absent = (await discoverTables(await tableReachOf(armazem, armazemFake()))).find(
    ({ declaration }) => declaration.name === 'financeiro',
  )
  assert.deepEqual(absent, { declaration: tableOf(armazem, 'financeiro'), columns: null })
})

test('a descoberta para no primeiro lote sem resposta da fonte: os outros lotes não esperam o mesmo prazo de novo', async () => {
  const tables = armazem.tables
  assert.ok(tables?.discover !== undefined)
  const oneByBatch = {
    ...armazem,
    tables: { ...tables, discover: { ...tables.discover, tables: 1 } },
  }
  const reach = await tableReachOf(oneByBatch, armazemFake())
  let sent = 0
  const found = await discoverTables({
    ...reach,
    send: async () => {
      sent += 1
      return { kind: 'UNREACHABLE' } as const
    },
  })
  assert.equal(sent, 1)
  for (const name of ['notas', 'financeiro']) {
    const table = found.find(({ declaration }) => declaration.name === name)
    assert.equal(table?.columns, null)
    assert.partialDeepStrictEqual(table?.failed, {
      kind: 'FAILED',
      code: 'COPY_SOURCE_UNREACHABLE',
    })
  }

  const answering = armazemFake()
  const refused = await tableReachOf(oneByBatch, answering)
  answering.switches.refuseReads = true
  let asked = 0
  await discoverTables({
    ...refused,
    send: (request, at) => {
      asked += 1
      return refused.send(request, at)
    },
  })
  assert.equal(asked, 2, 'a source that answers is asked for every batch')
})

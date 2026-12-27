import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../platform/identity/test-library.ts'
import { CLIENTES, dataOn, WIDE_COLUMNS } from './test-data.ts'

test('dados: tabela larga demais', async (t) => {
  const on = await dataOn(t, WIDE_COLUMNS)
  const response = await on.rows(on.ana, 'colunas')
  assert.deepEqual([response.statusCode, codeOf(response)], [422, 'APP_TABLE_TOO_WIDE'])
})

test('dados: o registro não leva dado', async (t) => {
  const on = await dataOn(t)
  on.hub.lines.length = 0
  assert.equal((await on.tables(on.ana)).statusCode, 200)
  assert.equal((await on.rows(on.ana, CLIENTES)).statusCode, 200)
  const reads = on.hub.lines.filter(({ message }) => message === 'APP_DATA_READ')
  assert.equal(reads.length, 4, 'the app catalog, the counts, one table and its page')
  for (const { fields } of reads) {
    assert.deepEqual(Object.keys(fields).sort(), ['answer', 'companyId', 'projectId'])
    assert.equal(fields.answer, 'ROWS')
  }
  const written = JSON.stringify(on.hub.lines)
  for (const secret of [CLIENTES, 'cliente 1', 'select ', 'sem_chave', 'item_pedido']) {
    assert.equal(written.includes(secret), false, secret)
  }
})

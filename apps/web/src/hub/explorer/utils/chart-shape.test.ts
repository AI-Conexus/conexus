import assert from 'node:assert/strict'
import { test } from 'node:test'
import { barsOf, chartShapeOf } from './chart-shape.ts'

function columns(...types: string[]) {
  return types.map((type, at) => ({ name: `c${at}`, type }))
}

const NOT = { kind: 'NOT_DRAWABLE' }

test('uma coluna de texto e uma de número viram barras, em qualquer ordem', () => {
  for (const number of ['tinyint', 'smallint', 'integer', 'bigint', 'real', 'float', 'double']) {
    assert.deepEqual(chartShapeOf(columns('varchar', number)), {
      kind: 'BARS',
      label: 0,
      value: 1,
    })
  }
  for (const number of ['decimal', 'decimal(38,2)', 'DECIMAL(10, 0)']) {
    assert.deepEqual(chartShapeOf(columns(number, 'char(3)')), {
      kind: 'BARS',
      label: 1,
      value: 0,
    })
  }
  assert.deepEqual(chartShapeOf(columns('string', 'bigint')), { kind: 'BARS', label: 0, value: 1 })
})

test('qualquer outro formato não vira barras', () => {
  for (const types of [
    [],
    ['varchar'],
    ['bigint'],
    ['bigint', 'double'],
    ['varchar', 'varchar'],
    ['varchar', 'bigint', 'bigint'],
    ['date', 'bigint'],
    ['varchar', 'timestamp(3)'],
    ['boolean', 'bigint'],
    ['array(varchar)', 'bigint'],
  ]) {
    assert.deepEqual(chartShapeOf(columns(...types)), NOT, types.join())
  }
})

test('cada linha vira uma barra, e uma célula sem valor não vira zero', () => {
  assert.deepEqual(
    barsOf(
      [
        ['10.50', 'Ana'],
        [null, 'Bia'],
        ['0', null],
      ],
      { label: 1, value: 0 },
    ),
    [
      { label: 'Ana', value: 10.5 },
      { label: 'Bia', value: null },
      { label: '', value: 0 },
    ],
  )
})

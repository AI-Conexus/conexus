// What a spreadsheet's header and cells become, whatever the system that gave them.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GridCell } from '@conexus/connector-sdk'
import { columnNamesOf, columnsAfterGap, SourceTable, textOfCell } from '@conexus/connector-sdk'

test('a header loses its accents and punctuation, and a leading digit gets c_', () => {
  assert.deepEqual(columnNamesOf(['Preço (R$)', '  Data de Início ', '2026', 'ID']), [
    'preco_r',
    'data_de_inicio',
    'c_2026',
    'id',
  ])
})

test('the header ends at its first empty cell', () => {
  assert.deepEqual(columnNamesOf(['a', 'b', '   ', 'c']), ['a', 'b'])
  assert.deepEqual(columnNamesOf(['', 'a']), [])
  // What the window says is left out: the titled cells after the gap, never the empty ones.
  assert.equal(columnsAfterGap(['a', 'b', '   ', 'c', '', 'd']), 2)
  assert.equal(columnsAfterGap(['a', 'b', '', ' ']), 0)
  assert.equal(columnsAfterGap(['a']), 0)
})

test('a name that repeats, or is taken, gets its cell, and no two columns are alike', () => {
  assert.deepEqual(columnNamesOf(['Nome', 'nome', 'NOME']), ['nome_a1', 'nome_b1', 'nome_c1'])
  assert.deepEqual(columnNamesOf(['Linha', 'valor'], ['linha']), ['linha_a1', 'valor'])
  // A header that already says what a cell's suffix would.
  assert.deepEqual(columnNamesOf(['nome_b1', 'nome', 'nome']), ['nome_b1', 'nome_b1_2', 'nome_c1'])
})

test('a header with no letter nor digit is named by its column, past z too', () => {
  const header = [...Array.from({ length: 26 }, (_, at) => `c${at}`), '%', '$']
  assert.deepEqual(columnNamesOf(header).slice(-2), ['c_aa1', 'c_ab1'])
})

test('every name fits the lake’s column rule, a long one repeated too', () => {
  const long = 'x'.repeat(90)
  const names = columnNamesOf([long, long, `9${long}`])
  assert.deepEqual(
    names.map((name) => name.length),
    [60, 60, 60],
  )
  assert.equal(new Set(names).size, 3)
  for (const name of names) SourceTable.parse(name)
})

test('a cell is the same text for every company', () => {
  const cells: [GridCell, string | null][] = [
    [null, null],
    [{ type: 'text', value: '' }, null],
    [{ type: 'text', value: 'R$ 12,50' }, 'R$ 12,50'],
    [{ type: 'number', value: 12.5 }, '12.5'],
    [{ type: 'number', value: 0 }, '0'],
    [{ type: 'boolean', value: false }, 'false'],
    // Serial 46366 is 2026-12-10 on a spreadsheet's calendar; 0.60416… is 14:30.
    [{ type: 'date', value: 46366 }, '2026-12-10'],
    [{ type: 'timestamp', value: 46366 + 14.5 / 24 }, '2026-12-10T14:30:00'],
    [{ type: 'date', value: 1 }, '1899-12-31'],
    // Some minutes are no exact binary fraction of a day; a date keeps its day at any hour of it.
    [{ type: 'timestamp', value: 46366 + 5 / 1440 }, '2026-12-10T00:05:00'],
    [{ type: 'timestamp', value: 46366 + (14 * 60 + 10) / 1440 }, '2026-12-10T14:10:00'],
    [{ type: 'date', value: 46366.999999 }, '2026-12-10'],
    [{ type: 'time', value: (14 * 60 + 10) / 1440 }, '14:10:00'],
    [{ type: 'time', value: 0 }, '00:00:00'],
    [{ type: 'time', value: 1.5 }, '1.5'],
  ]
  for (const [cell, text] of cells) assert.equal(textOfCell(cell), text, JSON.stringify(cell))
})

test('a number that is no date stays the number, so one odd cell stops nothing', () => {
  for (const value of [1e12, -1e9, 5e6])
    assert.equal(textOfCell({ type: 'date', value }), String(value))
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TreatedTable, TreatedTableRun, TreatmentModel } from './treatment.ts'

const TREATED = {
  layer: 'silver',
  id: '11111111-1111-4111-8111-111111111111',
  name: 'sankhya__notas',
  label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
  connectionId: '00000000-0000-4000-8000-0000000000a1',
  description: { 'pt-BR': 'Notas.', en: 'Invoices.' },
  columns: [
    { name: 'nunota', type: { 'pt-BR': 'número', en: 'number' }, description: null },
    { name: 'dtneg', type: null, description: null },
  ],
  readBy: [],
  created: { at: '2026-11-02T13:00:00.000Z', by: { name: 'Marina' } },
  lastRun: null,
  tests: [],
  lastBuiltAt: null,
  rows: null,
  bytes: null,
}

test('a tabela tratada traz o rótulo e o tipo de cada coluna, que pode faltar; sem eles, não passa', () => {
  const parsed = TreatedTable.parse(TREATED)
  assert.ok(parsed.layer === 'silver')
  assert.deepEqual(parsed.label, TREATED.label)
  assert.deepEqual(
    parsed.columns.map((column) => column.type),
    [{ 'pt-BR': 'número', en: 'number' }, null],
  )
  const { label: _label, ...unlabelled } = TREATED
  assert.equal(TreatedTable.safeParse(unlabelled).success, false)
  const untyped = { ...TREATED, columns: [{ name: 'nunota', description: null }] }
  assert.equal(TreatedTable.safeParse(untyped).success, false)
})

test('uma rodada da tabela exige a hora de início além do fim', () => {
  const ended = {
    run: TREATED.id,
    result: { status: 'BUILT', rows: 3, at: '2026-12-13T13:02:00Z' },
  }
  const started = { ...ended, startedAt: '2026-12-13T13:00:00Z' }
  assert.deepEqual(TreatedTableRun.parse(started), started)
  assert.equal(TreatedTableRun.safeParse(ended).success, false)
})

test('o detalhe do tratamento não traz as rodadas da tabela', () => {
  const model = {
    id: TREATED.id,
    name: 'venda',
    description: 'Vendas',
    versions: [],
    active: null,
    proposal: null,
  }
  assert.deepEqual(TreatmentModel.parse({ ...model, runs: [] }), model)
})

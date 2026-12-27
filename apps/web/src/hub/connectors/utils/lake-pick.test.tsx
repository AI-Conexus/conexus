import { LakeTableName } from '@conexus/contracts'
import { expect, test } from 'vitest'
import type { Table } from './lake-pick.ts'
import { isFuture, prefixOf, shownPrefix, tablesOf } from './lake-pick.ts'
import { TABLES } from './test-lake-fixtures.ts'

function tableOf(source: string): Table {
  const found = TABLES.find((one) => one.source === source)
  if (found === undefined) throw new Error(`the fixtures hold no table ${source}`)
  return found
}

function suggested(table: Table, name: string): Table {
  return { ...table, copy: { kind: 'UNMARKED', suggested: LakeTableName.parse(name) } }
}

test('o prefixo de um conector com hífen troca o hífen por _ e termina em __', () => {
  expect(prefixOf('mercado-livre')).toBe('mercado_livre__')
  expect(prefixOf('sankhya')).toBe('sankhya__')
})

test('o nome de uma tabela sugerida sem o prefixo é editado inteiro, sem o prefixo ao lado', () => {
  const plain = suggested(tableOf('TGFCAB'), 'notas')
  expect(shownPrefix('sankhya__', plain)).toBe('')
  const picks = { parts: {}, marked: new Set(['TGFCAB']) }
  expect(tablesOf('sankhya__', [plain], picks, [])).toEqual([{ source: 'TGFCAB', name: 'notas' }])
  expect(shownPrefix('sankhya__', tableOf('TGFCAB'))).toBe('sankhya__')
})

test('a data de hoje não é futura, a de amanhã é, e vazia não é', () => {
  const day = new Date()
  expect(isFuture(day.toLocaleDateString('sv-SE'))).toBe(false)
  day.setDate(day.getDate() + 1)
  expect(isFuture(day.toLocaleDateString('sv-SE'))).toBe(true)
  expect(isFuture('')).toBe(false)
})

test('uma tabela marcada que a tela não lista continua na parte; uma desmarcada sai', () => {
  const held = [
    { source: 'TGFOLD', name: 'sankhya__antiga' },
    { source: 'TGFCAB', name: 'sankhya__notas' },
  ]
  const nothing = { parts: {}, marked: new Set<string>() }
  expect(tablesOf('sankhya__', [tableOf('TGFCAB')], nothing, held)).toEqual([held[0]])
})

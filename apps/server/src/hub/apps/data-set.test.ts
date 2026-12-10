import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Manifest } from '@conexus/app-contract'
import { dataSetOf } from './public.ts'
import { folder } from './test-version-folder.ts'

const NOTAS = { alias: 'notas', table: 'sankhya__tgfcab', columns: ['nunota'] }

function reading(...data: object[]) {
  return Manifest.parse(folder({ data }).manifest)
}

function monthsOf(column: string, months: number) {
  return { ...NOTAS, window: { column, months } }
}

function setOf(live: Manifest | null, published: Manifest | null) {
  const read = dataSetOf(live, published)
  assert.ok(read.kind === 'SET')
  return [...read.set.values()]
}

test('o conjunto é a união das colunas das duas versões e a janela maior', () => {
  const live = reading(monthsOf('dtneg', 3))
  const published = reading({ ...monthsOf('dtneg', 12), columns: ['vlrnota', 'nunota'] })
  assert.deepEqual(setOf(live, published), [
    { ...monthsOf('dtneg', 12), columns: ['nunota', 'vlrnota'] },
  ])
  assert.deepEqual(setOf(published, live)[0]?.window, { column: 'dtneg', months: 12 })
})

test('sem janela numa versão, ou em colunas diferentes, o dado vem inteiro', () => {
  for (const other of [NOTAS, monthsOf('dtfatur', 3)]) {
    assert.deepEqual(setOf(reading(monthsOf('dtneg', 3)), reading(other)), [NOTAS])
    assert.deepEqual(setOf(reading(other), reading(monthsOf('dtneg', 3))), [NOTAS])
  }
})

test('uma versão só, ou nenhuma, dá o conjunto dela', () => {
  assert.deepEqual(setOf(null, reading(NOTAS)), [NOTAS])
  assert.deepEqual(setOf(reading(NOTAS), null), [NOTAS])
  assert.deepEqual(setOf(null, null), [])
})

test('o apelido em duas tabelas não tem união', () => {
  const moved = reading({ ...NOTAS, table: 'sankhya__tgfite' })
  assert.deepEqual(dataSetOf(reading(NOTAS), moved), { kind: 'CHANGED', alias: 'notas' })
})

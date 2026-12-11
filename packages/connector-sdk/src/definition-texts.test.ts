import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineConnector } from '@conexus/connector-sdk'
import { armazem } from './test-connector.ts'

test('um texto do conector vazio num dos dois idiomas é recusado, dizendo o campo', () => {
  const { category, summary, subjects } = armazem
  assert.throws(
    () => defineConnector({ ...armazem, category: { ...category, en: '' } }),
    /armazem: category\.en$/,
  )
  assert.throws(
    () => defineConnector({ ...armazem, summary: { ...summary, 'pt-BR': '  ' } }),
    /armazem: summary\.pt-BR$/,
  )
  assert.throws(
    () =>
      defineConnector({
        ...armazem,
        subjects: { ...subjects, vendas: { 'pt-BR': 'Vendas', en: '' } },
      }),
    /armazem: subjects\.vendas\.en$/,
  )
})

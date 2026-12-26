import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineConnector } from '@conexus/connector-sdk'
import { armazem, lojas } from './test-connector.ts'

test('um texto do conector vazio num dos dois idiomas é recusado, dizendo o campo', () => {
  const { summary, subjects } = armazem
  assert.throws(
    // @ts-expect-error a type off the list does not compile either
    () => defineConnector({ ...armazem, category: 'outros' }),
    /Unknown category in armazem: "outros"$/,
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

test('uma leitura ou escrita sem o nome ou o resumo num dos idiomas é recusada, dizendo a operação', () => {
  const [write] = armazem.writes ?? []
  assert.ok(write)
  const unnamed = { ...lojas, label: { ...lojas.label, en: '' } }
  const reads = armazem.operations.filter((operation) => operation.id !== lojas.id)
  assert.throws(
    () => defineConnector({ ...armazem, operations: [unnamed, ...reads], check: unnamed }),
    /armazem\.lojas: label\.en$/,
  )
  const silent = { ...write, summary: { ...write.summary, 'pt-BR': '' } }
  assert.throws(
    () => defineConnector({ ...armazem, writes: [silent] }),
    /armazem\.lancarPedido: summary\.pt-BR$/,
  )
})

test('a copy-only read without an English label is refused, naming the operation', () => {
  const { tables } = armazem
  assert.ok(tables?.discover && tables.readTable)
  const { discover, readTable } = tables
  function unnamed<T extends { label: { en: string } }>(operation: T) {
    return { ...operation, label: { ...operation.label, en: '' } }
  }
  const cases = [
    [
      'discover',
      { ...tables, discover: { ...discover, operation: unnamed(discover.operation) } },
      'dicionario',
    ],
    ['months', { ...tables, months: tables.months && unnamed(tables.months) }, 'meses'],
    ['ceiling', { ...tables, ceiling: tables.ceiling && unnamed(tables.ceiling) }, 'teto'],
    [
      'readTable.operation',
      { ...tables, readTable: { ...readTable, operation: unnamed(readTable.operation) } },
      readTable.operation.id,
    ],
    [
      'readTable.count',
      { ...tables, readTable: { ...readTable, count: unnamed(readTable.count) } },
      readTable.count.id,
    ],
  ] as const
  for (const [, changed, id] of cases)
    assert.throws(
      () => defineConnector({ ...armazem, tables: changed }),
      new RegExp(`armazem\\.${id}: label\\.en$`),
    )
})

test('um campo colado sem o nome ou a ajuda num dos idiomas é recusado, dizendo o campo', () => {
  const { auth } = armazem
  assert.ok(auth.kind === 'client_credentials')
  const { appKey } = auth.fields
  assert.ok(appKey)
  function withAppKey(field: NonNullable<typeof appKey>) {
    return () =>
      defineConnector({
        ...armazem,
        auth: { ...auth, fields: { ...auth.fields, appKey: field } },
      })
  }
  const { help } = appKey
  assert.throws(
    withAppKey({ ...appKey, help: { ...help, text: { 'pt-BR': 'Na tela.', en: '' } } }),
    /armazem: fields\.appKey\.help\.text\.en$/,
  )
  assert.throws(
    withAppKey({ ...appKey, label: { 'pt-BR': ' ', en: 'Application key' } }),
    /armazem: fields\.appKey\.label\.pt-BR$/,
  )
})

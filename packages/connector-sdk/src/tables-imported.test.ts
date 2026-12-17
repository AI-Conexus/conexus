import assert from 'node:assert/strict'
import { test } from 'node:test'
import { defineConnector, defineTables } from '@conexus/connector-sdk'
import { armazem } from './test-connector.ts'

const TABLE = defineTables({
  declared: [
    {
      name: 'teste',
      label: { 'pt-BR': 'Teste', en: 'Test' },
      description: { 'pt-BR': 'Uma tabela de teste.', en: 'A test table.' },
      group: 'vendas',
      source: { kind: 'TABLE', table: 'TESTE' },
      key: ['NUNOTA'],
      mode: { kind: 'CHANGED', column: 'ALTERADO', registry: false },
      deletes: { kind: 'WHOLE_READ' },
      history: false,
      columns: {
        kind: 'DECLARED',
        columns: [
          { name: 'NUNOTA', type: 'bigint', description: null, path: 'NUNOTA' },
          { name: 'ALTERADO', type: 'timestamp', description: null, path: 'ALTERADO' },
        ],
      },
    },
  ],
}).declared[0]

/** The declaration as JSON gives it, which never went through `defineTables`. */
function imported(deletes: unknown) {
  const { id: _id, tables, ...rest } = armazem
  const plain = JSON.parse(JSON.stringify({ ...TABLE, deletes }))
  return () =>
    defineConnector({
      ...rest,
      id: 'armazem',
      tables: { ...tables, declared: [...(tables?.declared ?? []), plain] },
    })
}

test('a declaração que não passa por defineTables recusa o deletes mal feito, com a tabela', () => {
  const nothing = /^Error: teste declares no way its deleted rows leave$/
  assert.throws(imported(undefined), nothing)
  assert.throws(imported({ kind: 'SOFT' }), nothing)
  assert.throws(
    imported({ kind: 'LISTED', list: 'fantasma', key: ['NUNOTA'] }),
    /^Error: fantasma removes from teste, not declared$/,
  )
  assert.doesNotThrow(imported({ kind: 'WHOLE_READ' }))
})

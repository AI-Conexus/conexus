import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Connector } from '@conexus/connector-sdk'
import { defineConnector } from '@conexus/connector-sdk'
import { armazem, lojas } from './test-connector.ts'
import { recibo, recibos, withReceipts } from './test-connector-recibos.ts'

function limited(a: Partial<Pick<Connector, 'callLimit' | 'waits'>> & { cost?: number }) {
  const { cost, ...rest } = a
  const check = cost === undefined ? lojas : { ...lojas, cost }
  const operations = armazem.operations.map((each) => (each === lojas ? check : each))
  return defineConnector({ ...armazem, ...rest, operations, check })
}

test('a cota da cópia: unidades e janela juntas, inteiras e positivas, e nenhuma chamada custa mais que as unidades', () => {
  limited({ callLimit: { countedBy: 'ACCOUNT', units: 100, perMs: 60_000 }, cost: 60 })
  limited({ cost: 5 })
  assert.throws(
    () => limited({ callLimit: { countedBy: 'ACCOUNT', units: 100 } }),
    /units without their window/,
  )
  for (const [units, perMs] of [
    [0, 60_000],
    [1.5, 60_000],
    [100, 0],
  ])
    assert.throws(
      () => limited({ callLimit: { countedBy: 'ACCOUNT', units, perMs } }),
      /no whole units/,
      `${units} ${perMs}`,
    )
  for (const cost of [0, 2.5, 101])
    assert.throws(
      () => limited({ callLimit: { countedBy: 'ACCOUNT', units: 100, perMs: 60_000 }, cost }),
      /lojas costs/,
      `${cost}`,
    )
})

test('a espera no corpo: o padrão captura o instante', () => {
  limited({ waits: { body: { path: 'error.message', pattern: 'Retry after (\\S+Z)' } } })
  assert.throws(
    () => limited({ waits: { body: { path: 'error.message', pattern: 'Retry after \\S+Z' } } }),
    /captures no instant/,
  )
  assert.throws(() => limited({ waits: { body: { path: 'error', pattern: '(' } } }), SyntaxError)
})

test('o custo do detalhe de uma tabela, que não é uma das operações, também cabe na cota', () => {
  const tables = withReceipts().tables ?? assert.fail()
  const costly = { ...recibo, cost: 101 }
  const declared = tables.declared.map((table) =>
    table.source.kind === 'OPERATION' && table.source.detail !== undefined
      ? {
          ...table,
          source: { ...table.source, detail: { ...table.source.detail, operation: costly } },
        }
      : table,
  )
  assert.throws(
    () =>
      defineConnector({
        ...armazem,
        operations: [...armazem.operations, recibos],
        callLimit: { countedBy: 'ACCOUNT', units: 100, perMs: 60_000 },
        tables: { ...tables, declared },
      }),
    /recibo costs 101/,
  )
})

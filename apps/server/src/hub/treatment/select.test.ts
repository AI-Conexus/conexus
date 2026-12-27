import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TableRef } from '@conexus/contracts'
import type { LastStatus, ModelGraph } from './public.ts'
import { ModelName, selection } from './public.ts'

function ref(layer: string, table: string) {
  return TableRef.parse({ layer, table })
}

const GRAPH: ModelGraph = [
  { name: ModelName.parse('silver__sankhya__notas'), inputs: [ref('bronze', 'sankhya__notas')] },
  {
    name: ModelName.parse('silver__sankhya__parceiros'),
    inputs: [ref('bronze', 'sankhya__parceiros')],
  },
  { name: ModelName.parse('gold__venda'), inputs: [ref('silver', 'sankhya__notas')] },
  { name: ModelName.parse('gold__painel'), inputs: [ref('gold', 'venda')] },
]

function last(entries: Record<string, 'BUILT' | 'FAILED' | 'SKIPPED'>): LastStatus {
  return new Map(Object.entries(entries).map(([name, status]) => [ModelName.parse(name), status]))
}

const ALL_BUILT = last({
  silver__sankhya__notas: 'BUILT',
  silver__sankhya__parceiros: 'BUILT',
  gold__venda: 'BUILT',
  gold__painel: 'BUILT',
})

test('a seleção: os modelos abaixo da tabela copiada, até o último que a lê por outro modelo', () => {
  assert.deepEqual(selection(GRAPH, [ref('bronze', 'sankhya__notas')], ALL_BUILT), [
    'silver__sankhya__notas',
    'gold__venda',
    'gold__painel',
  ])
  assert.deepEqual(selection(GRAPH, [ref('bronze', 'sankhya__parceiros')], ALL_BUILT), [
    'silver__sankhya__parceiros',
  ])
})

test('a seleção: nada a tratar quando a tabela copiada não tem modelo e tudo foi gravado', () => {
  assert.deepEqual(selection(GRAPH, [ref('bronze', 'sankhya__vendedores')], ALL_BUILT), [])
  assert.deepEqual(selection([], [ref('bronze', 'sankhya__notas')], new Map()), [])
})

test('a seleção: o nunca gravado e o que falhou ou pulou por último entram, com o que está abaixo deles', () => {
  assert.deepEqual(
    selection(
      GRAPH,
      [ref('bronze', 'sankhya__parceiros')],
      last({ ...Object.fromEntries(ALL_BUILT), gold__venda: 'FAILED' }),
    ),
    ['silver__sankhya__parceiros', 'gold__venda', 'gold__painel'],
  )
  assert.deepEqual(
    selection(
      GRAPH,
      [ref('bronze', 'sankhya__parceiros')],
      last({ ...Object.fromEntries(ALL_BUILT), gold__painel: 'SKIPPED' }),
    ),
    ['silver__sankhya__parceiros', 'gold__painel'],
  )
  const firstLake = selection(GRAPH, [ref('bronze', 'sankhya__parceiros')], new Map())
  assert.deepEqual(
    firstLake,
    GRAPH.map(({ name }) => name),
  )
})

test('a seleção: uma tabela copiada sem molde e sem leitor não junta os não gravados (critério 26)', () => {
  const failed = last({ ...Object.fromEntries(ALL_BUILT), gold__venda: 'FAILED' })
  assert.deepEqual(selection(GRAPH, [ref('bronze', 'sankhya__vendedores')], failed), [])
  assert.deepEqual(selection(GRAPH, [ref('bronze', 'sankhya__vendedores')], new Map()), [])
})

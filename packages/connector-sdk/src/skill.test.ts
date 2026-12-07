import assert from 'node:assert/strict'
import { test } from 'node:test'
import { connectorSkill, defineConnector, toolNameOf } from '@conexus/connector-sdk'
import { armazem } from './test-connector.ts'

test('a conformidade recusa uma parte escrita que nomeia uma ferramenta do conector', () => {
  const { id: _id, ...rest } = armazem
  const tool = toolNameOf(armazem, 'pedidos')
  function naming(content: string, references: Record<string, string> = {}) {
    return { ...rest, id: 'armazem', skill: { written: { content, references } } }
  }
  assert.throws(
    () => defineConnector(naming(`---\nname: x\n---\nUse ${tool}.`)),
    /names armazem_pedidos/,
  )
  assert.throws(
    () => defineConnector(naming('---\nname: x\n---\n', { 'vendas.md': 'armazem_lancarPedido' })),
    /names armazem_lancarPedido/,
  )
})

test('as tabelas com o nome da empresa: o rótulo, a descrição, a origem, "desde" só na que a data limita, e só as marcadas', () => {
  const { content } = connectorSkill(armazem, [
    {
      name: 'armazem_vendas',
      label: 'Notas e pedidos',
      description: 'Cabeçalho de toda nota e pedido.',
      source: 'NOTAS',
      since: '2026-01-01',
    },
    {
      name: 'armazem_parceiros',
      label: 'Parceiros',
      description: 'Todo cliente e fornecedor.',
      source: 'PARCEIROS',
      since: null,
    },
  ])
  const generated = content.slice(content.indexOf('## A ligação'), content.indexOf('\n\n# '))
  assert.ok(generated.includes('Cada tabela traz só as linhas desta ligação.'))
  assert.ok(
    generated.includes(
      '- `armazem_vendas`: Notas e pedidos. Cabeçalho de toda nota e pedido. Origem: `NOTAS`. Desde 2026-01-01.',
    ),
  )
  assert.ok(
    generated.includes(
      '- `armazem_parceiros`: Parceiros. Todo cliente e fornecedor. Origem: `PARCEIROS`.\n',
    ) || generated.endsWith('Origem: `PARCEIROS`.'),
  )
  assert.ok(!generated.includes('armazem_notas_itens'), 'uma tabela não marcada não aparece')
  assert.ok(
    !connectorSkill(armazem, []).content.includes('As tabelas no lago'),
    'sem tabela, sem a seção',
  )
})

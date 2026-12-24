import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { MATRIZ, openTables } from '../test-lake.tsx'
import { copiedLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const KEYLESS = 'Sem chave primária: cada cópia substitui a tabela inteira no lago.'

test('as tabelas de um banco: o aviso de sem chave só na tabela sem chave, e o nome fora do padrão sem caixa', async () => {
  const [first, second] = copiedLake(['TGFCAB']).tables
  if (first === undefined || second === undefined) throw new Error('two tables')
  const lake = copiedLake(['TGFCAB'], {
    tables: [first, { ...second, keyless: true }],
    uncopyable: ['public.Itens Pedido'],
  })
  const { section } = await openTables(server, { lake })
  fireEvent.click(within(section).getByRole('button', { name: /^Outras tabelas/ }))
  expect(await screen.findAllByText(KEYLESS)).toHaveLength(1)
  const odd = screen.getByText('public.Itens Pedido').closest('li')
  expect(odd?.textContent).toContain('Peça à TI uma view com nome simples.')
  expect(odd?.querySelector('[role="checkbox"]')).toBeNull()
})

test('um banco cuja leitura falhou não oferece Escolher, e diz por quê', async () => {
  const database = {
    reach: 'DIRECT',
    discovery: { kind: 'FAILED', code: 'COPY_SOURCE_UNREACHABLE' },
  } as const
  const { section } = await openTables(server, {
    connections: [{ ...MATRIZ, database }],
    lake: copiedLake([], { tables: [] }),
  })
  expect(within(section).getByRole('button', { name: 'Escolher o que copiar' })).toHaveProperty(
    'disabled',
    true,
  )
  expect(screen.getAllByText('O banco não respondeu no endereço informado.')).toHaveLength(1)
})

test('uma tabela de banco ainda sem cópia não diz "0 colunas"', async () => {
  const copied = copiedLake(['TGFCAB'])
  const lake = {
    ...copied,
    tables: copied.tables.map((table) => ({
      ...table,
      dictionary: { kind: 'FOUND' as const, columns: 0 },
    })),
  }
  const { section } = await openTables(server, { lake })
  expect(section.textContent).not.toContain('0 colunas')
})

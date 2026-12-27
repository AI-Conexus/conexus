import type { LakeTablesOfConnection } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { connectionsHub, mount, pageOf, viewOf } from '../test-hub.tsx'
import { MATRIZ } from '../test-lake.tsx'
import { connectionOf, MERCADO_LIVRE } from '../utils/test-fixtures.ts'
import { copiedLake, NO_LAKE, NOT_SERVED, readyLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const COPIED = ['TGFCAB', 'TGFITE']
function lake(fields: Partial<LakeTablesOfConnection> = {}) {
  return copiedLake(COPIED, { startDate: '2021-11-24', ...fields })
}

test('a ligação tem as abas do dia, das tabelas, das execuções e do Acesso, com os fatos e o Caderno no Acesso', async () => {
  const view = viewOf({ connections: [MATRIZ], lake: lake() })
  server.use(...connectionsHub(view).handlers)
  mount(pageOf(MATRIZ))
  // Choosing what to copy stays on the connection's page, after the first mark too (criterion 12).
  fireEvent.click(await screen.findByRole('tab', { name: /^Tabelas/ }))
  const copied = within(await screen.findByRole('region', { name: 'Tabelas no lake' }))
  expect(copied.getAllByRole('checkbox').length).toBeGreaterThan(0)
  expect(copied.getByRole('button', { name: 'Salvar' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: /^Execuções/ })).toBeTruthy()
  fireEvent.click(screen.getByRole('tab', { name: 'Acesso' }))
  expect(await screen.findByRole('region', { name: 'A ligação' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'Caderno' })).toBeTruthy()
})

test('uma ligação de outro sistema não tem abas nem a seção', async () => {
  const other = connectionOf({ connector: 'mercado-livre', name: 'Loja', state: 'ACTIVE' })
  const view = viewOf({ connections: [other], connectors: [MERCADO_LIVRE], lake: NO_LAKE })
  let reads = 0
  server.use(
    http.get('*/api/companies/*/connections/*/lake-tables', () => {
      reads += 1
      return undefined
    }),
    ...connectionsHub(view).handlers,
  )
  mount(pageOf(other))
  expect(await screen.findByRole('heading', { name: 'Loja' })).toBeTruthy()
  await waitFor(() => expect(reads).toBe(1))
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(screen.getByRole('region', { name: 'Caderno' })).toBeTruthy()
  expect(screen.queryByRole('tab', { name: /^Tabelas/ })).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Visão geral' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Tabelas no lake' })).toBeNull()
})

test('a fonte que a cópia não lê continua com as abas', async () => {
  const view = viewOf({
    connections: [MATRIZ],
    lake: readyLake({ lake: NOT_SERVED, tables: [] }),
  })
  server.use(...connectionsHub(view).handlers)
  mount(pageOf(MATRIZ))
  expect(await screen.findByRole('tab', { name: /^Tabelas/ })).toBeTruthy()
  expect(screen.getByRole('tab', { name: /^Execuções/ })).toBeTruthy()
})

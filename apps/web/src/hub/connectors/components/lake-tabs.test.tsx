import type { LakeTablesOfConnection } from '@conexus/hub-api'
import { screen, waitFor, within } from '@testing-library/react'
import { http } from 'msw'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { connectionsHub, mount, pageOf, sourceOf, viewOf } from '../test-hub.tsx'
import { MATRIZ } from '../test-lake.tsx'
import { connectionOf, MERCADO_LIVRE } from '../utils/test-fixtures.ts'
import { copiedLake, NO_LAKE, NOT_SERVED, readyLake } from '../utils/test-lake-fixtures.ts'

const server = hubServer()

const COPIED = ['TGFCAB', 'TGFITE']
function lake(fields: Partial<LakeTablesOfConnection> = {}) {
  return copiedLake(COPIED, { startDate: '2021-11-24', ...fields })
}

test('a ligação não tem as abas Tabelas e Rodadas: tem os fatos, o Caderno e "Ver em Dados"', async () => {
  const view = viewOf({ connections: [MATRIZ], lake: lake() })
  server.use(...connectionsHub(view).handlers)
  mount(pageOf(MATRIZ))
  const link = await screen.findByRole('link', { name: 'Ver em Dados' })
  expect(link.getAttribute('href')).toBe(sourceOf(MATRIZ))
  expect(screen.queryByRole('tab', { name: 'Tabelas' })).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Rodadas' })).toBeNull()
  // Choosing what to copy stays on the connection's page, after the first mark too (criterion 12).
  const copied = within(await screen.findByRole('region', { name: 'Tabelas no lake' }))
  expect(copied.getAllByRole('checkbox').length).toBeGreaterThan(0)
  expect(copied.getByRole('button', { name: 'Salvar' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'A ligação' })).toBeTruthy()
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
  expect(screen.queryByRole('tab', { name: 'Tabelas' })).toBeNull()
  expect(screen.queryByRole('tab', { name: 'Visão geral' })).toBeNull()
  expect(screen.queryByRole('region', { name: 'Tabelas no lake' })).toBeNull()
})

test('a fonte que a cópia não lê continua com as duas abas', async () => {
  const view = viewOf({
    connections: [MATRIZ],
    lake: readyLake({ lake: NOT_SERVED, tables: [] }),
  })
  server.use(...connectionsHub(view).handlers)
  mount(sourceOf(MATRIZ))
  expect(await screen.findByRole('tab', { name: 'Tabelas' })).toBeTruthy()
  expect(screen.getByRole('tab', { name: 'Últimas cópias' })).toBeTruthy()
})

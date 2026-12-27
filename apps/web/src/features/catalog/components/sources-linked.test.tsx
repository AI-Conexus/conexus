import type { LakeTableSummary } from '@conexus/contracts'
import { ConnectionId } from '@conexus/contracts'
import { screen } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../../connectors/test-hub.tsx'
import { connectionsHub, mount, viewOf } from '../../connectors/test-hub.tsx'
import { connectionOf, MERCADO_LIVRE, SANKHYA } from '../../connectors/utils/test-fixtures.ts'
import { catalogOf } from '../test-catalog.ts'
import { lakeRun, lakeTable } from '../test-hub.tsx'

const server = hubServer()
const SOURCES = `/${COMPANY.nickname}/data/sources`

function open(fields: Partial<View>, tables: LakeTableSummary[] = [], search = '') {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () => HttpResponse.json({ runs: [] })),
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json(tables)),
    http.get(`*/api/companies/${COMPANY.id}/lake-catalog`, () =>
      HttpResponse.json(catalogOf({ tables })),
    ),
    ...connectionsHub(viewOf({ connectors: [MERCADO_LIVRE], ...fields })).handlers,
  )
  mount(`${SOURCES}${search}`)
}

test('um sistema que não copia aparece em Ligadas como "Lido na hora"', async () => {
  const live = connectionOf({ connector: 'mercado-livre', name: 'Loja', state: 'ACTIVE' })
  open({ connections: [live] })
  expect(await screen.findByText('Lido na hora')).toBeTruthy()
})

test('com nada ligado, Fontes mostra os sistemas para escolher o primeiro', async () => {
  open({ connections: [] })
  expect(await screen.findByRole('link', { name: MERCADO_LIVRE.name })).toBeTruthy()
})

test('o cartão de Conectores diz a cópia caída, mesmo quando a caída não é a primeira ligação', async () => {
  const first = connectionOf({
    id: ConnectionId.parse('11111111-1111-4111-8111-111111111111'),
    name: 'Loja',
  })
  const fallen = connectionOf({
    id: ConnectionId.parse('22222222-2222-4222-8222-222222222222'),
    name: 'Matriz',
  })
  const of = { id: fallen.id, name: fallen.name, connector: fallen.connector }
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: null,
    system: null,
  })
  const tables = [lakeTable({ connection: of, lastRun })]
  open({ connectors: [SANKHYA], connections: [first, fallen] }, tables, '?view=connectors')
  expect(await screen.findByText(/^Caiu em /)).toBeTruthy()
})

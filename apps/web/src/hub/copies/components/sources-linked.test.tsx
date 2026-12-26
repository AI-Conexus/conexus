import { screen } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../../connectors/test-hub.tsx'
import { connectionsHub, mount, viewOf } from '../../connectors/test-hub.tsx'
import { connectionOf, MERCADO_LIVRE } from '../../connectors/utils/test-fixtures.ts'
import { catalogOf } from '../test-catalog.ts'

const server = hubServer()
const SOURCES = `/${COMPANY.nickname}/data/sources`

function open(fields: Partial<View>) {
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/data-runs`, () => HttpResponse.json({ runs: [] })),
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => HttpResponse.json([])),
    http.get(`*/api/companies/${COMPANY.id}/lake-catalog`, () =>
      HttpResponse.json(catalogOf({ tables: [] })),
    ),
    ...connectionsHub(viewOf({ connectors: [MERCADO_LIVRE], ...fields })).handlers,
  )
  mount(SOURCES)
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

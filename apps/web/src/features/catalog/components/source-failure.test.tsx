import { screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer } from '../../../platform/test-hub.tsx'
import type { View } from '../../connectors/test-hub.tsx'
import { connectionsHub, mount, pageOf, viewOf } from '../../connectors/test-hub.tsx'
import { MATRIZ } from '../../connectors/test-lake.tsx'
import { copiedLake } from '../../connectors/utils/test-lake-fixtures.ts'
import { catalogOf } from '../test-catalog.ts'
import { lakeRun, lakeTable } from '../test-hub.tsx'

// Card #2334, capture `r2-fonte-a-falha`: the strip at the top of a fallen source's page.
const server = hubServer()

const FELL = lakeRun({
  outcome: 'ERROR',
  code: 'COPY_SOURCE_UNREACHABLE',
  failedTable: null,
  system: null,
})

/** The Matriz's page, and the strip around the one button that asks it to work again. */
async function strip(fields: Partial<View>) {
  server.use(...connectionsHub(viewOf({ connections: [MATRIZ], ...fields })).handlers)
  mount(pageOf(MATRIZ))
  const button = await screen.findByRole('button', { name: /de novo$/ })
  const box = button.closest<HTMLElement>('[data-slot="alert-box"]')
  if (box === null) throw new Error('the button is outside the strip')
  return within(box)
}

test('a página de uma fonte caída diz no alto o que caiu, o motivo e o que fazer', async () => {
  const tables = copiedLake(['TGFCAB']).tables.map((table) =>
    table.copy.kind === 'MARKED' ? { ...table, copy: { ...table.copy, lastRun: FELL } } : table,
  )
  const said = await strip({ lake: copiedLake(['TGFCAB'], { tables }) })
  expect(said.getByRole('alert').textContent).toMatch(
    /^Matriz caiu em \d\d\/\d\d às .*1 tabela caiu com ele\. Nada se perdeu\.$/,
  )
  expect(said.getByText(/Sankhya/)).toBeTruthy()
  expect(screen.getAllByRole('button', { name: 'Copiar de novo' })).toHaveLength(1)
})

test('numa ligação recusada sem cópia caída, a faixa diz o estado e pede Conectar de novo', async () => {
  const refused = {
    ...MATRIZ,
    state: 'NEEDS_REAUTH',
    refusedAt: '2026-11-02T13:00:00.000Z',
  } as const
  const said = await strip({ connections: [refused], lake: copiedLake(['TGFCAB']) })
  expect(said.getByRole('alert').textContent).toMatch(/^Chaves recusadas desde /)
  expect(said.getByText(/^As chaves foram recusadas pelo Sankhya\./)).toBeTruthy()
  expect(said.getByRole('button', { name: 'Conectar de novo' })).toBeTruthy()
})

test('num banco recusado com a cópia caída no login, a faixa diz o motivo do banco', async () => {
  const fell = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_LOGIN_REFUSED',
    failedTable: null,
    system: null,
  })
  const tables = copiedLake(['TGFCAB']).tables.map((table) =>
    table.copy.kind === 'MARKED' ? { ...table, copy: { ...table.copy, lastRun: fell } } : table,
  )
  const refused = {
    ...MATRIZ,
    state: 'NEEDS_REAUTH',
    refusedAt: '2026-11-02T13:00:00.000Z',
  } as const
  const said = await strip({ connections: [refused], lake: copiedLake(['TGFCAB'], { tables }) })
  expect(await said.findByText('O banco recusou o usuário ou a senha.')).toBeTruthy()
  expect(said.queryByText(/^As chaves foram recusadas/)).toBeNull()
})

// Card #2424: a scheduled round after the refusal only records it.
test('a faixa de uma ligação recusada diz a hora da recusa, não a da rodada que a registrou', async () => {
  const recorded = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_NEEDS_REAUTH',
    failedTable: null,
    system: null,
  })
  const tables = copiedLake(['TGFCAB']).tables.map((table) =>
    table.copy.kind === 'MARKED' ? { ...table, copy: { ...table.copy, lastRun: recorded } } : table,
  )
  const refused = {
    ...MATRIZ,
    state: 'NEEDS_REAUTH',
    refusedAt: '2026-10-30T13:00:00.000Z',
  } as const
  const said = await strip({ connections: [refused], lake: copiedLake(['TGFCAB'], { tables }) })
  expect(await said.findByText(/^Matriz caiu em 30\/10 às /)).toBeTruthy()
})

const MATRIZ_OF = { id: MATRIZ.id, name: MATRIZ.name, connector: MATRIZ.connector }

function tablesRead(answer: () => Response | Promise<Response>) {
  return http.get(`*/api/companies/${COMPANY.id}/connections/:connectionId/lake-tables`, answer)
}

const UNREAD = [
  ['a caminho', () => new Promise<Response>(() => undefined)],
  ['que falhou', () => HttpResponse.json({}, { status: 500 })],
] as const

test.each(UNREAD)(
  'com a leitura das tabelas %s, a cópia caída continua com o seu botão',
  async (_, answer) => {
    const lake = copiedLake(['TGFCAB'], { lastRun: FELL })
    // The page's own tables are unread; the catalog, which Fontes reads, already says the fall.
    const fallen = lakeTable({ connection: MATRIZ_OF, lastRun: FELL })
    server.use(
      tablesRead(answer),
      http.get(`*/api/companies/${COMPANY.id}/lake-catalog`, () =>
        HttpResponse.json(catalogOf({ tables: [fallen] })),
      ),
      ...connectionsHub(viewOf({ connections: [MATRIZ], lake })).handlers,
    )
    mount(pageOf(MATRIZ))
    expect(await screen.findByRole('button', { name: 'Copiar de novo' })).toBeTruthy()
  },
)

test('o membro com a leitura das tabelas que falhou lê a falha e tenta de novo', async () => {
  const lake = copiedLake(['TGFCAB'])
  const view = viewOf({ connections: [MATRIZ], mayManage: false, role: 'member', lake })
  const failed = tablesRead(() => HttpResponse.json({}, { status: 500 }))
  server.use(failed, ...connectionsHub(view).handlers)
  mount(pageOf(MATRIZ))
  // The read retries before it gives up.
  const again = await screen.findByRole('button', { name: 'Tentar de novo' }, { timeout: 20_000 })
  expect(again).toBeTruthy()
})

test('o membro com a leitura das tabelas a caminho vê que ainda está lendo', async () => {
  const lake = copiedLake(['TGFCAB'])
  const view = viewOf({ connections: [MATRIZ], mayManage: false, role: 'member', lake })
  const pending = tablesRead(() => new Promise<Response>(() => undefined))
  server.use(pending, ...connectionsHub(view).handlers)
  mount(pageOf(MATRIZ))
  await screen.findByRole('heading', { name: 'Matriz', level: 1 })
  // Only the access panel and the facts are left beside the skeleton: no tab of an empty copy.
  await waitFor(() => expect(document.querySelector('[data-slot=skeleton].h-32')).toBeTruthy())
  expect(screen.queryByRole('tab')).toBeNull()
})

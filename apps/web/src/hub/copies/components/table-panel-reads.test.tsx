import { TreatedTables } from '@conexus/contracts'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { HttpResponse, http } from 'msw'
import { expect, test } from 'vitest'
import { COMPANY } from '../../../platform/fixtures.ts'
import { hubServer, refusal } from '../../../platform/test-hub.tsx'
import { tableViewOf } from '../test-catalog.ts'
import { LIST, lakeTable, openData, treatedTable } from '../test-hub.tsx'

// What a table page reads beyond its own table, when a read fails or a run changes it, and where
// the focus of its panel goes.
const server = hubServer()
const BRONZE = `${LIST}/bronze/sankhya__notas`
const SILVER_ID = '44444444-4444-4444-8444-444444444444'
const NAME = 'sankhya__t4'
const SILVER = `${LIST}/silver/${NAME}`
const ROWS = {
  kind: 'ROWS' as const,
  columns: [{ name: 'pagamento', type: 'varchar' }],
  rows: [['pix']],
  more: false,
  copiedAt: null,
}

function silver(status: 'BUILT' | 'FAILED', rows: number) {
  const run = { status, at: '2026-11-02T13:05:00.000Z' }
  return TreatedTables.parse({
    lake: 'CURRENT',
    lastRun: null,
    tables: [
      treatedTable(
        'silver',
        SILVER_ID,
        status === 'BUILT' ? { ...run, rows, tests: [] } : { ...run, failure: 'x', line: null },
      ),
    ],
  })
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

test('o Escape depois de "Última execução" leva o foco à aba Execuções, não ao começo da página', async () => {
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE)
  const page = await main()
  const cell = (await page.findByText('pix')).closest('td') ?? document.body
  cell.focus()
  fireEvent.click(cell)
  const panel = within(await page.findByRole('complementary', { name: 'Detalhes da tabela' }))
  fireEvent.click(panel.getByRole('button', { name: /Deu certo|Copiado|Em dia/ }))
  await waitFor(() => expect(cell.isConnected).toBe(false))
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
  await waitFor(() => expect(page.queryByRole('complementary')).toBeNull())
  expect(document.activeElement).toBe(page.getByRole('tab', { name: 'Execuções' }))
})

test('um membro com a tabela aberta não perde a página quando a lista do painel falha, e uma tentativa relê as duas', async () => {
  openData(server, { tables: [lakeTable()], rows: ROWS }, BRONZE, 'member')
  let down = true
  const asked: string[] = []
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-tables`, () => {
      asked.push('lake-tables')
      return down ? refusal('DATABASE_UNAVAILABLE') : HttpResponse.json([lakeTable()])
    }),
    http.get(`*/api/companies/${COMPANY.id}/connections`, () => {
      asked.push('connections')
      return down
        ? refusal('DATABASE_UNAVAILABLE')
        : HttpResponse.json({ connectors: [], connections: [], mayManage: false })
    }),
  )
  const page = await main()
  await page.findByRole('grid')
  fireEvent.click(page.getByRole('button', { name: 'Detalhes da tabela' }))
  const panel = within(await page.findByRole('complementary', { name: 'Detalhes da tabela' }))
  const retry = await panel.findByRole('button', { name: 'Tentar de novo' }, { timeout: 10_000 })
  expect(page.getByRole('grid')).toBeTruthy()
  expect(page.getByRole('tablist')).toBeTruthy()
  down = false
  asked.length = 0
  fireEvent.click(retry)
  await waitFor(() => expect(panel.queryByRole('button', { name: 'Tentar de novo' })).toBeNull())
  expect([...new Set(asked)].sort()).toEqual(['connections', 'lake-tables'])
}, 30_000)

test('a página aberta por um membro relê a tabela da Prata enquanto um tratamento roda', async () => {
  openData(server, { granted: silver('BUILT', 3), rows: ROWS }, SILVER, 'member')
  let treating = true
  server.use(
    http.get(`*/api/companies/${COMPANY.id}/lake-layers/silver/tables/${NAME}`, () => {
      const view = tableViewOf({ treated: silver('BUILT', treating ? 3 : 9) }, 'silver', NAME)
      return HttpResponse.json({ ...view, treating })
    }),
  )
  const page = await main()
  expect(await page.findByText(/^3 linhas · mostrando 1/)).toBeTruthy()
  // The run ends; only a read the page asks by itself finds that out.
  treating = false
  expect(
    await page.findByText(/^9 linhas · mostrando 1/, undefined, { timeout: 9_000 }),
  ).toBeTruthy()
}, 30_000)

test('um membro que abre uma tabela da Prata com falha não vê a faixa de quem lê o motivo', async () => {
  openData(server, { granted: silver('FAILED', 0), rows: ROWS }, SILVER, 'member')
  const page = await main()
  await page.findByRole('grid')
  expect(document.querySelector('[data-slot=alert-box]')).toBeNull()
  expect(page.queryByRole('button', { name: 'Tratar agora' })).toBeNull()
})

test('um membro vê Mover desligado na página de uma tabela da Prata, e quem pode', async () => {
  openData(server, { granted: silver('BUILT', 3), rows: ROWS }, SILVER, 'member')
  const page = await main()
  await page.findByRole('grid')
  expect(page.getByRole('button', { name: 'Mover' })).toHaveProperty('disabled', true)
  expect(
    page.getByText(
      'Só o dono ou um administrador cria pastas, move tabelas e dá acesso aos dados.',
    ),
  ).toBeTruthy()
})

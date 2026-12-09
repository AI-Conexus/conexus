import { LakeCopyRun } from '@conexus/hub-api'
import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../platform/test-hub.tsx'
import { LIST, lakeRun, lakeTable, openData } from './test-hub.tsx'

// Decision 1a of #1943: a round that stopped on one table leaves the tables it copied up to date,
// and every sentence about it names the table by its label.
const server = hubServer()

const PRICES = lakeTable({
  id: '55555555-5555-4555-8555-555555555555',
  name: 'sankhya_precos',
  label: 'Preços',
  source: 'TGFTAB',
})
const PARTNERS_LABEL = 'Parceiros (clientes e fornecedores)'
const PARTNERS = lakeTable({
  id: '66666666-6666-4666-8666-666666666666',
  name: 'sankhya_parceiros',
  label: PARTNERS_LABEL,
  source: 'TGFPAR',
})
const NEVER = lakeTable({
  id: '77777777-7777-4777-8777-777777777777',
  name: 'sankhya_notas',
  label: 'Notas e pedidos',
  source: 'TGFCAB',
})

const STOPPED = lakeRun({
  outcome: 'ERROR',
  code: 'COPY_COLUMN_TYPE_CHANGED',
  failedTable: 'sankhya_parceiros',
  system: null,
  changedColumn: {
    name: 'CODPARC',
    from: { type: 'bigint', decimal: null },
    to: { type: 'text', decimal: null },
  },
})

function line(table: { id: string; name: string; label: string }, state: string) {
  return { id: table.id, name: table.name, label: table.label, state, read: 1, ...MOMENTS }
}
const MOMENTS = { startedAt: null, endedAt: null, totals: null }

const ROUND = LakeCopyRun.parse({
  run: STOPPED,
  tables: [line(PRICES, 'COPIED'), line(PARTNERS, 'FAILED'), line(NEVER, 'NOT_REACHED')],
})

const HELD = {
  tables: [PRICES, PARTNERS, NEVER].map((one) => lakeTable({ ...one, lastRun: STOPPED })),
  rounds: [ROUND],
}
const CLICK = `clique Ler de novo em ${PARTNERS_LABEL}.`

function rowOf(main: ReturnType<typeof within>, label: string) {
  const row = main.getByRole('link', { name: label }).closest('tr')
  if (row === null) throw new Error(`the row of ${label}`)
  return row
}

test('Dados: a tabela que a rodada copiou diz Em dia, sem frase; a que não foi alcançada diz Com erro e nomeia o rótulo', async () => {
  openData(server, HELD, LIST)
  await screen.findByRole('navigation', { name: 'Dados' })
  const main = within(screen.getByRole('main'))
  await main.findByRole('link', { name: 'Preços' })
  const prices = rowOf(main, 'Preços')
  expect(await within(prices).findByText('Em dia')).toBeTruthy()
  expect(prices.textContent).not.toContain('Com erro')
  expect(prices.textContent).not.toContain('mudou de tipo')
  const never = rowOf(main, 'Notas e pedidos')
  expect(within(never).getByText('Com erro')).toBeTruthy()
  expect(never.textContent).toContain(CLICK)
  expect(never.textContent).not.toContain('sankhya_parceiros')
})

async function openPage(table: ReturnType<typeof lakeTable>) {
  openData(server, HELD, `${LIST}/lake/${table.id}`)
  await screen.findByRole('heading', { name: table.label })
  return within(screen.getByRole('main'))
}

test('a página da tabela que a rodada copiou diz Em dia, sem a frase da outra', async () => {
  const main = await openPage(PRICES)
  expect((await main.findAllByText('Em dia')).length).toBeGreaterThan(0)
  expect(main.queryByText('Com erro')).toBeNull()
  expect(main.queryByText(/mudou de tipo/)).toBeNull()
})

test('a página da tabela que a rodada não alcançou nomeia a outra pelo rótulo', async () => {
  const main = await openPage(NEVER)
  await main.findAllByText('Com erro')
  const panel = main.getByRole('tabpanel').textContent
  expect(panel).toContain(CLICK)
  expect(panel).not.toContain('sankhya_parceiros')
})

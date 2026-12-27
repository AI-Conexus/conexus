import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { hubServer } from '../../../platform/test-hub.tsx'
import { built, failed, listOf, notas, openTreatment } from '../../transformation/test-hub.tsx'
import { connection, LIST, lakeRun, lakeTable, openData } from '../test-hub.tsx'

// A failed table as the approved capture draws it: a box with the alert icon under the tab strip,
// the same on every tab, with the action inside it, and "caiu" on Execuções and Qualidade.
const server = hubServer()
const BRONZE = `${LIST}/bronze/sankhya__notas`
const SILVER = `${LIST}/silver/sankhya__notas`
const ROWS = {
  kind: 'ROWS' as const,
  columns: [{ name: 'NUNOTA', type: 'bigint' }],
  rows: [['1']],
  more: false,
  copiedAt: null,
}

async function main() {
  await screen.findByRole('navigation', { name: 'Dados' }, { timeout: 25_000 })
  return within(screen.getByRole('main'))
}

function bronzeFailed() {
  const lastRun = lakeRun({
    outcome: 'ERROR',
    code: 'COPY_SOURCE_UNREACHABLE',
    failedTable: 'sankhya__notas',
    system: null,
  })
  openData(server, { rows: ROWS, tables: [lakeTable({ lastRun })] }, BRONZE)
}

/** The box that holds the failure's sentence and its action. */
function box(alert: HTMLElement): HTMLElement {
  const found = alert.closest<HTMLElement>('[data-slot="alert-box"]')
  if (found === null) throw new Error('the failure is not in its box')
  return found
}

test('Bronze caída: a faixa é uma caixa com o ícone, sob as abas, com Religar dentro', async () => {
  bronzeFailed()
  const page = await main()
  const alert = await page.findByRole('alert')
  expect(alert.closest('[data-slot="page-header"]')).toBeNull()
  const failure = box(alert)
  expect(failure.querySelector('svg[aria-hidden="true"]')).not.toBeNull()
  expect(within(failure).getByRole('link', { name: 'Copiar de novo' })).toBeTruthy()
  const strip = page.getByRole('tablist')
  expect(strip.compareDocumentPosition(failure) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('Bronze caída: Execuções e Qualidade dizem caiu, e a faixa segue em Qualidade', async () => {
  bronzeFailed()
  const page = await main()
  await page.findByRole('alert')
  expect(page.getByRole('tab', { name: 'Execuções caiu' })).toBeTruthy()
  fireEvent.click(page.getByRole('tab', { name: 'Qualidade caiu' }))
  expect(await page.findByRole('alert')).toBeTruthy()
})

test('Prata caída: a mesma caixa, sob as abas, e o sinal nas duas abas', async () => {
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    view: { list: listOf({ tables: [notas({ lastRun: failed('TREAT_ENGINE_FAILED') })] }) },
  })
  const page = await main()
  const failure = box(await page.findByRole('alert'))
  expect(failure.closest('[data-slot="page-header"]')).toBeNull()
  expect(within(failure).getByRole('button', { name: 'Rodar agora' })).toBeTruthy()
  expect(page.getByRole('tab', { name: 'Execuções caiu' })).toBeTruthy()
  expect(page.getByRole('tab', { name: 'Qualidade caiu' })).toBeTruthy()
})

test('uma tabela sem falha não abre espaço vazio entre as abas e a grade', async () => {
  openTreatment(server, {
    path: SILVER,
    rows: ROWS,
    view: { list: listOf({ tables: [notas({ lastRun: built() })] }) },
  })
  const page = await main()
  const strip = (await page.findByRole('tablist')).parentElement?.parentElement?.nextElementSibling
  expect(strip?.childElementCount).toBeGreaterThan(0)
})

// Card #2424: the table page says the hour the other screens say.
for (const role of ['owner', 'member'] as const) {
  test(`Bronze de uma fonte recusada diz a hora da recusa, não a da rodada: ${role}`, async () => {
    const lastRun = lakeRun({
      outcome: 'ERROR',
      code: 'COPY_SOURCE_NEEDS_REAUTH',
      failedTable: null,
      system: null,
    })
    openData(
      server,
      {
        rows: ROWS,
        connections: [connection({ state: 'NEEDS_REAUTH', refusedAt: '2026-10-30T13:00:00.000Z' })],
        tables: [lakeTable({ lastRun })],
      },
      BRONZE,
      role,
    )
    const page = await main()
    expect((await page.findAllByText(/Caiu em 30\/10/)).length).toBeGreaterThan(0)
    expect(page.queryByText(/02\/11/)).toBeNull()
  })
}

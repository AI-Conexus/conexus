import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { listLakeTableRuns } from '@conexus/contracts'
import type { Page } from 'playwright-core'
import { createHarness, DESKTOP, ok } from './layout-harness.ts'
import { COMPANY } from './src/lib/fixtures.ts'
import { STATES } from './sweep-states.ts'
import { COPIED } from './sweep-treatment-states.ts'

// Card #2444: below 1366 px a side column beside a list left its fixed columns no room, and one
// value was printed over the next.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

async function opened(name: string, width: number, more = {}): Promise<Page> {
  const state = STATES.find((one) => one.name === name)
  if (state === undefined) throw new Error(`no state "${name}"`)
  const page = await harness.open(state.path, {
    viewport: { ...DESKTOP, width },
    replies: { ...state.replies, ...more },
    now: state.now,
  })
  page.setDefaultTimeout(5000)
  await state.settle(page)
  return page
}

/** No cell of the screen's tables holds more than it shows, and the named column has `least` px. */
async function fits(page: Page, column: number, least = 100) {
  const tables = page.locator('table')
  await tables.first().waitFor()
  const spills = await tables
    .locator('th, td')
    .evaluateAll((cells) =>
      cells
        .filter((cell) => !cell.closest('.sr-only') && cell.scrollWidth > cell.clientWidth)
        .map((cell) => `${cell.scrollWidth - cell.clientWidth}px: ${cell.textContent}`),
    )
  assert.deepEqual(spills, [])
  const widths = await tables.evaluateAll(
    (all, at) =>
      all.map((table) => table.querySelector(`tbody tr > :nth-child(${at})`)?.clientWidth),
    column,
  )
  for (const width of widths) {
    assert.ok(width === undefined || width >= least, `column ${column} is ${width}px wide`)
  }
}

const TABLE_RUNS = {
  [`GET /api/companies/${COMPANY.id}/lake-tables/${COPIED.id}/runs`]: ok(listLakeTableRuns, [
    {
      id: '33333333-3333-4333-8333-333333333333',
      startedAt: '2026-11-02T13:12:00.000Z',
      endedAt: '2026-11-02T13:54:08.000Z',
      whole: false,
      attempt: 1,
      outcome: 'COMPLETE',
      read: 1184020,
      written: 1184020,
      machine: null,
    },
  ]),
}

for (const width of [1024, 1180]) {
  test(`em ${width}: os tratamentos cabem nas colunas`, async () => {
    const page = await opened('Dados, Tratamentos com a proposta à espera', width)
    await fits(page, 1)
    await page.close()
  })

  test(`em ${width}: o registro de leituras cabe nas colunas`, async () => {
    const page = await opened('Registro de dados, a lista', width)
    await fits(page, 1)
    await page.close()
  })

  test(`em ${width}: as execuções do dia têm o nome de cada uma`, async () => {
    const page = await opened('Dados, as execuções com uma que caiu', width)
    await fits(page, 2)
    await page.close()
  })

  test(`em ${width}: as execuções de uma tabela cabem nas colunas`, async () => {
    const page = await opened('Dados, uma tabela do Bronze', width, TABLE_RUNS)
    await page.getByRole('tab', { name: 'Execuções' }).click()
    await page.getByText('1.184.020').first().waitFor()
    // Its first column is the start, which may stand on two lines but never over the next.
    await fits(page, 1, 40)
    await page.close()
  })
}

for (const width of [1024, 1180, 1280]) {
  test(`em ${width}: as colunas de uma tabela cabem ao lado dos detalhes`, async () => {
    const page = await opened('Dados, o painel da tabela aberto', width)
    await page.getByRole('tab', { name: /^Colunas/ }).click()
    await fits(page, 1)
    await page.close()
  })
}

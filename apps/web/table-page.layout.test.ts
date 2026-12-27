import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  LakeTableSummary,
  listConnections,
  listLakeTableRuns,
  listLakeTables,
  readCompanyData,
} from '@conexus/contracts'
import { createHarness, DESKTOP, ok, PHONE, SMALL_PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { OWNER, projectsPage } from './sweep-replies.ts'

// The tab strip of a lake table is as tall as its tabs: the browser's own scrollbars, which the
// headless shell hides by default, must find nothing to scroll (issue 1385).
const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const MATRIZ = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  connector: 'sankhya',
  name: 'Matriz',
  slug: 'matriz',
  connectorVersion: '1',
  state: 'ACTIVE',
  linkedBy: null,
  linkedAt: '2026-11-01T12:00:00.000Z',
  testedAt: null,
  refusedAt: null,
  testedBy: null,
  account: null,
  database: null,
} as const
const TABLE = LakeTableSummary.parse({
  id: '11111111-1111-4111-8111-111111111111',
  connection: { id: MATRIZ.id, name: 'Matriz', connector: 'sankhya' },
  name: 'sankhya_notas',
  label: { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' },
  description: { 'pt-BR': 'Cabeçalho das notas e pedidos', en: 'Invoice and order headers' },
  source: 'TGFCAB',
  mode: { kind: 'CHANGED', column: 'DTALTER', registry: false },
  interval: '24h',
  startDate: null,
  rows: 118402,
  bytes: 6_100_000,
  created: { at: '2026-11-02T13:00:00.000Z', by: { name: 'Marina' } },
  columns: [
    {
      name: 'NUNOTA',
      type: 'inteiro',
      description: { 'pt-BR': 'Chave da nota', en: 'Invoice key' },
    },
  ],
  lastRun: {
    id: '22222222-2222-4222-8222-222222222222',
    startedAt: '2026-11-02T13:00:00.000Z',
    endedAt: '2026-11-02T13:02:14.000Z',
    whole: false,
    attempt: 1,
    outcome: 'COMPLETE',
    read: 118402,
    written: 118402,
    machine: null,
  },
  next: '2026-11-03T13:00:00.000Z',
  missing: null,
})
const API = `/api/companies/${COMPANY.id}`
const replies = {
  ...OWNER,
  ...projectsPage(COMPANY.id),
  [`GET ${API}/connections`]: ok(listConnections, {
    connectors: [],
    connections: [MATRIZ],
    mayManage: true,
  }),
  [`GET ${API}/lake-tables`]: ok(listLakeTables, [TABLE]),
  [`POST ${API}/data/read`]: ok(readCompanyData, {
    kind: 'ROWS',
    columns: [{ name: 'NUNOTA', type: 'inteiro' }],
    rows: [['1']],
    more: false,
    copiedAt: '2026-11-02T13:02:14.000Z',
  }),
  [`GET ${API}/lake-tables/${TABLE.id}/runs`]: ok(listLakeTableRuns, [
    {
      id: '33333333-3333-4333-8333-333333333333',
      startedAt: '2026-11-02T13:12:00.000Z',
      endedAt: '2026-11-02T13:13:00.000Z',
      whole: false,
      attempt: 3,
      outcome: 'ERROR',
      code: 'COPY_SOURCE_UNREACHABLE',
      failedTable: null,
      hiddenTable: false,
      changedColumn: null,
      system: null,
      retryAt: null,
      read: 0,
      written: 0,
      machine: null,
    },
  ]),
}

test(`"tentativa 3 de 3" fica numa linha só em ${DESKTOP.width}px`, async () => {
  const page = await harness.open(`/${COMPANY.nickname}/data/bronze/${TABLE.name}`, {
    viewport: DESKTOP,
    replies,
  })
  await page.getByRole('tab', { name: 'Execuções' }).click()
  const kind = page.getByText(/tentativa\s3\sde\s3$/)
  await kind.waitFor()
  const lines = await kind.evaluate((cell) => {
    const text = cell.firstChild
    if (!(text instanceof Text)) throw new Error('the round kind is not one text')
    const count = document.createRange()
    count.setStart(text, text.data.indexOf('tentativa'))
    count.setEnd(text, text.length)
    return new Set([...count.getClientRects()].map((rect) => rect.top)).size
  })
  assert.equal(lines, 1)
  assert.deepEqual(page.problems, [])
  await page.close()
})

for (const viewport of [DESKTOP, PHONE, SMALL_PHONE]) {
  test(`a faixa de abas da tabela não rola em nenhum sentido em ${viewport.width}px`, async () => {
    const page = await harness.open(`/${COMPANY.nickname}/data/bronze/${TABLE.name}`, {
      viewport,
      replies,
    })
    const tabs = page.getByRole('tablist')
    await tabs.waitFor()
    const drawn = await tabs.evaluate((list) => {
      if (!(list instanceof HTMLElement)) throw new Error('the tab list is not an HTML element')
      const style = getComputedStyle(list)
      const borderBelow = Number.parseFloat(style.borderBottomWidth)
      return {
        scrollbarWidth: list.offsetWidth - list.clientWidth - 2 * list.clientLeft,
        scrollbarHeight: list.offsetHeight - list.clientHeight - list.clientTop - borderBelow,
        pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    assert.deepEqual(drawn, { scrollbarWidth: 0, scrollbarHeight: 0, pageOverflow: 0 })
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

const WIDE = Array.from({ length: 14 }, (_, at) => ({ name: `COLUNA_${at}`, type: 'texto' }))
const gridReplies = {
  ...replies,
  [`POST ${API}/data/read`]: ok(readCompanyData, {
    kind: 'ROWS',
    columns: WIDE,
    rows: Array.from({ length: 60 }, (_, row) => WIDE.map((_, at) => `valor ${row}.${at}`)),
    more: false,
    copiedAt: '2026-11-02T13:02:14.000Z',
  }),
}

// The grid keeps its header and its row numbers in view while it scrolls, with the details panel
// closed or open, and the page itself never scrolls sideways (criterion 18 of #2182).
for (const [viewport, panel] of [
  [DESKTOP, false],
  [DESKTOP, true],
  [PHONE, true],
] as const) {
  test(`a grade segura o cabeçalho e o número da linha em ${viewport.width}px, painel ${panel ? 'aberto' : 'fechado'}`, async () => {
    const page = await harness.open(`/${COMPANY.nickname}/data/bronze/${TABLE.name}`, {
      viewport,
      replies: gridReplies,
    })
    const grid = page.locator('table').first()
    await grid.waitFor()
    if (panel) await page.getByRole('button', { name: 'Detalhes da tabela' }).click()
    // At least 24 rows in sight at 1366x900 (criterion 2 of #2444).
    const last = await page.locator('tbody tr').nth(23).boundingBox()
    if (viewport === DESKTOP && !panel) assert.ok(last && last.y + last.height <= DESKTOP.height)
    const held = await grid.evaluate(async (table) => {
      const box = table.parentElement
      if (!(box instanceof HTMLElement)) throw new Error('the grid has no scrolling box')
      box.scrollTo({ top: 200, left: 300 })
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      const edge = box.getBoundingClientRect()
      const header = table.querySelector('thead th:not(:first-child)')
      const number = table.querySelector('tbody th')
      if (header === null || number === null)
        throw new Error('the grid has no header or row number')
      return {
        scrolled: box.scrollTop > 0 && box.scrollLeft > 0,
        headerAtTop: Math.abs(header.getBoundingClientRect().top - edge.top) < 2,
        numberAtLeft: Math.abs(number.getBoundingClientRect().left - edge.left) < 2,
        pageOverflow: Math.max(
          0,
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      }
    })
    assert.deepEqual(held, {
      scrolled: true,
      headerAtTop: true,
      numberAtLeft: true,
      pageOverflow: 0,
    })
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

test(`em ${DESKTOP.width}px, a célula escolhida se lê numa linha par e o Escape lhe devolve o foco`, async () => {
  const page = await harness.open(`/${COMPANY.nickname}/data/bronze/${TABLE.name}`, {
    viewport: DESKTOP,
    replies: gridReplies,
  })
  const cell = page.getByRole('gridcell', { name: 'valor 1.1', exact: true })
  await cell.click()
  const panel = page.getByRole('complementary', { name: 'Detalhes da tabela' })
  await panel.waitFor()
  await panel.getByText('Tamanho', { exact: true }).click()
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  // Row 2 is tinted: opaque fills, so no value scrolls under the number, and the chosen cell differs.
  await page.mouse.move(0, 0)
  function fill(one: Element) {
    return getComputedStyle(one).backgroundColor
  }
  const number = await page.locator('tbody th').nth(1).evaluate(fill)
  const beside = await page.getByRole('gridcell', { name: 'valor 1.2', exact: true }).evaluate(fill)
  assert.equal(number, await page.locator('tbody th').nth(0).evaluate(fill))
  assert.doesNotMatch(`${number} ${beside}`, /\/|rgba/, 'a fill of a tinted row is translucent')
  assert.notEqual(await cell.evaluate(fill), beside, 'the chosen cell has the row fill')
  assert.notEqual(await cell.evaluate((one) => getComputedStyle(one).boxShadow), 'none')
  assert.equal(await cell.evaluate((one) => one === document.activeElement), true)
  assert.deepEqual(page.problems, [])
  await page.close()
})

// The approved capture's table page (Q8, Q9 of #2182): the grid as tall as the window leaves, its
// foot at the sheet's bottom, and the details docked as a column at the sheet's right edge, from the
// tab strip down, a little above the grid, with no title of its own.
test(`a grade vai até o pé da janela e o painel fica encaixado à direita em ${DESKTOP.width}px`, async () => {
  const page = await harness.open(`/${COMPANY.nickname}/data/bronze/${TABLE.name}`, {
    viewport: DESKTOP,
    replies: gridReplies,
  })
  await page.locator('table').first().waitFor()
  await page.getByRole('button', { name: 'Detalhes da tabela' }).click()
  const panel = page.getByRole('complementary', { name: 'Detalhes da tabela' })
  await panel.waitFor()
  const drawn = await page.evaluate(() => {
    const sheet = document.querySelector('main')?.getBoundingClientRect()
    const box = document.querySelector('table')?.parentElement?.getBoundingClientRect()
    const side = document.querySelector('aside[aria-label="Detalhes da tabela"]')
    const aside = side?.getBoundingClientRect()
    if (sheet === undefined || box === undefined || aside === undefined || side === null)
      throw new Error('the sheet, the grid or the panel is not drawn')
    const under = sheet.bottom - box.bottom
    const strip = document.querySelector('[role="tablist"]')?.getBoundingClientRect()
    if (strip === undefined) throw new Error('the tab strip is not drawn')
    return {
      // A healthy table has no notice: the grid starts right under the strip, as the capture draws.
      gridUnderStrip: box.top - strip.bottom >= 0 && box.top - strip.bottom < 16,
      gridToFoot: under >= 0 && under < 64,
      panelUnderStrip: Math.abs(aside.top - strip.bottom) <= 1,
      panelAtRight: Math.abs(aside.right - sheet.right) <= 1,
      panelToBottom: Math.abs(aside.bottom - sheet.bottom) <= 1,
      panelTitled: side.textContent?.includes('Detalhes da tabela') ?? false,
    }
  })
  assert.deepEqual(drawn, {
    gridUnderStrip: true,
    gridToFoot: true,
    panelUnderStrip: true,
    panelAtRight: true,
    panelToBottom: true,
    panelTitled: false,
  })
  assert.deepEqual(page.problems, [])
  await page.close()
})

// The details panel keeps every value inside it and inside the window on a wide screen.
test(`o painel aberto não corta nenhum valor em ${DESKTOP.width}px`, async () => {
  const page = await harness.open(`/${COMPANY.nickname}/data/bronze/${TABLE.name}`, {
    viewport: DESKTOP,
    replies,
  })
  await page.getByRole('button', { name: 'Detalhes da tabela' }).click()
  const panel = page.getByRole('complementary', { name: 'Detalhes da tabela' })
  await panel.waitFor()
  const cut = await panel.evaluate((aside) => {
    const edge = aside.getBoundingClientRect()
    const width = document.documentElement.clientWidth
    return [...aside.querySelectorAll('dd')]
      .filter((value) => {
        const box = value.getBoundingClientRect()
        return (
          box.right > edge.right + 1 || box.right > width || value.scrollWidth > value.clientWidth
        )
      })
      .map((value) => value.textContent)
  })
  assert.deepEqual(cut, [])
  assert.deepEqual(page.problems, [])
  await page.close()
})

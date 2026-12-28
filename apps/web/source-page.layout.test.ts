import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { LakeRun, listLakeCopyRuns } from '@conexus/contracts'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
import { COMPANY } from './src/lib/fixtures.ts'
import { DONE, SHOP } from './sweep-source-fixtures.ts'
import { SOURCE_RUN_IDS, sourcePageReplies } from './sweep-sources-states.ts'

// A source's page (card #2334): the day's lines open their run with a real pointer, and looking at
// another tab leaves the person where they are.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const PAGE = `/${COMPANY.nickname}/data/sources/${SHOP.slug}`

async function opened(viewport: typeof DESKTOP) {
  const page = await harness.open(PAGE, { viewport, replies: sourcePageReplies(DONE) })
  await page
    .getByRole('link', { name: /^Abrir \d\d:\d\d$/ })
    .first()
    .waitFor()
  return page
}

for (const viewport of [DESKTOP, PHONE]) {
  test(`em ${viewport.width}: cada "Abrir" do dia leva à sua execução`, async () => {
    // The three copies brought rows one after the other: one line, opening the newest.
    const page = await opened(viewport)
    const lines = page.getByRole('link', { name: /^Abrir \d\d:\d\d$/ })
    assert.equal(await lines.count(), 1)
    await pointAndClick(page, lines.first())
    await page.waitForURL((url) => url.searchParams.get('run') === SOURCE_RUN_IDS[0])
    assert.equal(new URL(page.url()).pathname, `/${COMPANY.nickname}/data/runs`)
    assert.deepEqual(page.problems, [])
    await page.close()
  })

  test(`em ${viewport.width}: trocar de aba não navega, e nada passa da largura`, async () => {
    const page = await opened(viewport)
    const address = page.url()
    for (const name of [/^Tabelas/, /^Execuções/, /^O dia$/]) {
      const tab = page.getByRole('tab', { name })
      await pointAndClick(page, tab)
      assert.equal(await tab.getAttribute('aria-selected'), 'true')
      assert.equal(page.url(), address)
    }
    const overflow = await page.evaluate(() => {
      const sheet = document.querySelector('[data-slot=sidebar-inset]') ?? document.body
      return sheet.scrollWidth - sheet.clientWidth
    })
    assert.ok(overflow <= 0, `${overflow}px wider than the screen`)
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

// Card #2444: the fixed columns of a round's tables left the name no room, over the start time.
for (const width of [1024, 1180, 1280, DESKTOP.width]) {
  test(`em ${width}: o nome de cada tabela da rodada tem a sua coluna`, async () => {
    const table = {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'sankhya__clientes',
      label: { 'pt-BR': 'public.clientes', en: 'public.clientes' },
      state: 'UPDATING' as const,
      read: 45,
      startedAt: DONE.startedAt,
      endedAt: DONE.startedAt,
      totals: null,
    }
    const page = await harness.open(PAGE, {
      viewport: { ...DESKTOP, width },
      replies: {
        ...sourcePageReplies(DONE),
        [`GET /api/companies/${COMPANY.id}/connections/${SHOP.id}/lake-copy/runs`]: ok(
          listLakeCopyRuns,
          [
            {
              run: LakeRun.parse({ ...DONE, endedAt: '2026-11-02T12:22:08.000Z' }),
              tables: [table],
            },
          ],
        ),
      },
    })
    await pointAndClick(page, page.getByRole('tab', { name: /^Execuções/ }))
    await pointAndClick(page, page.getByRole('button', { name: /^\d\d\/\d\d \d\d:\d\d$/ }))
    const name = page.getByText('public.clientes', { exact: true })
    // Every cell of the round's table: the name, and the longest state word too.
    await name.waitFor()
    const spills = await page
      .getByRole('table', { name: /^Tabelas/ })
      .locator('td')
      .evaluateAll((cells) => cells.map((cell) => cell.scrollWidth - cell.clientWidth))
    assert.deepEqual(
      spills.filter((spill) => spill > 0),
      [],
    )
    // The list of rounds around it: beside the facts panel from 1024 px its date button covered the
    // duration, and the last tab ran under the panel.
    const rounds = page.getByRole('table', { name: 'Execuções' })
    const cramped = await rounds
      .locator('th, td')
      .evaluateAll((cells) => cells.map((cell) => cell.scrollWidth - cell.clientWidth))
    assert.deepEqual(
      cramped.filter((spill) => spill > 0),
      [],
    )
    const tabs = await page
      .getByRole('tablist')
      .evaluate((list) => list.scrollWidth - list.clientWidth)
    assert.ok(tabs <= 0, `the tabs run ${tabs}px past their rail`)
    await page.getByRole('tab', { name: /^Acesso/ }).click({ trial: true, timeout: 2000 })
    // A column of no width cannot spill, since the name wraps a letter a line: measure it too.
    const column = await name.evaluate((element) => element.closest('td')?.clientWidth ?? 0)
    assert.ok(column >= 128, `the name column is ${column}px wide`)
    const overflow = await page.evaluate(() => {
      const sheet = document.querySelector('[data-slot=sidebar-inset]') ?? document.body
      return sheet.scrollWidth - sheet.clientWidth
    })
    assert.ok(overflow <= 0, `${overflow}px wider than the screen`)
    await page.close()
  })
}

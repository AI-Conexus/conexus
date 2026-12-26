import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, DESKTOP, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
import { COMPANY } from './src/platform/fixtures.ts'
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

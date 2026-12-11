import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, DESKTOP, PHONE } from './layout-harness.ts'
import { EXPLORER_STATES } from './sweep-explorer-states.ts'

const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const STATE = EXPLORER_STATES.find(
  (one) => one.name === 'Explorer, as primeiras linhas de uma tabela',
)

for (const viewport of [DESKTOP, PHONE]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`Explorer em ${viewport.width}px, ${scheme}: a lista ${viewport === PHONE ? 'em cima' : 'ao lado'}, e só a tabela rola de lado`, async () => {
      assert.ok(STATE)
      const page = await harness.open(STATE.path, { viewport, scheme, replies: STATE.replies })
      await STATE.settle(page)
      const list = await page.getByRole('navigation', { name: 'Explorer' }).boundingBox()
      const editor = await page.getByLabel('Consulta').boundingBox()
      assert.ok(list && editor)
      assert.deepEqual(
        { above: list.y + list.height <= editor.y, beside: list.x + list.width <= editor.x },
        { above: viewport === PHONE, beside: viewport === DESKTOP },
      )
      const drawn = await page.getByRole('table', { name: 'Notas e pedidos' }).evaluate((table) => {
        const scroller = table.parentElement
        return {
          tableScrolls: scroller !== null && scroller.scrollWidth > scroller.clientWidth,
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      })
      // Six columns are wider than a phone: the table scrolls, the page never does.
      assert.equal(drawn.pageOverflow, 0)
      if (viewport === PHONE) assert.equal(drawn.tableScrolls, true)
      assert.deepEqual(page.problems, [])
      await page.close()
    })
  }
}

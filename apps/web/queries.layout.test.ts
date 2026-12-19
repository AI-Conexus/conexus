import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, DESKTOP, PHONE } from './layout-harness.ts'
import { QUERIES_STATES } from './sweep-queries-states.ts'

const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const STATE = QUERIES_STATES.find(
  (one) => one.name === 'Consultas, uma salva aberta com o resultado na grade',
)

for (const viewport of [DESKTOP, PHONE]) {
  for (const scheme of ['light', 'dark'] as const) {
    test(`Consultas em ${viewport.width}px, ${scheme}: o editor tem a calha de linhas, e só a grade rola de lado`, async () => {
      assert.ok(STATE)
      const page = await harness.open(STATE.path, { viewport, scheme, replies: STATE.replies })
      await STATE.settle(page)
      const editor = await page.getByRole('textbox', { name: 'Consulta' }).boundingBox()
      const gutter = await page.locator('[data-slot=code-gutter]').boundingBox()
      assert.ok(editor && gutter)
      assert.ok(gutter.x + gutter.width <= editor.x + 1, 'the line numbers are beside the text')
      const drawn = await page.getByRole('grid', { name: 'Resultado' }).evaluate((grid) => {
        const scroller = grid.parentElement
        return {
          gridScrolls: scroller !== null && scroller.scrollWidth > scroller.clientWidth,
          pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        }
      })
      // Six columns are wider than a phone: the grid scrolls, the page never does.
      assert.equal(drawn.pageOverflow, 0)
      if (viewport === PHONE) assert.equal(drawn.gridScrolls, true)
      assert.deepEqual(page.problems, [])
      await page.close()
    })
  }
}

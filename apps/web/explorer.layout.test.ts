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
      const editor = await page.getByRole('textbox', { name: 'Consulta' }).boundingBox()
      assert.ok(list && editor)
      if (viewport === PHONE) assert.ok(list.y + list.height <= editor.y, 'the list is on top')
      else assert.ok(list.x + list.width <= editor.x, 'the list is beside')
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

// The harness serves the page under the Hub's `style-src 'self'`, so a `<style>` element or a
// style attribute written as text by the chart would be a console error here.
test('Explorer: o gráfico desenha as barras sob a política do Hub', async () => {
  const bars = EXPLORER_STATES.find((one) => one.name === 'Explorer, o resultado em barras')
  assert.ok(bars)
  const page = await harness.open(bars.path, { viewport: DESKTOP, replies: bars.replies })
  await bars.settle(page)
  const bar = page.locator('.recharts-bar-rectangle path').first()
  const drawn = await bar.evaluate((path) => ({
    painted: getComputedStyle(path).fill !== 'rgb(0, 0, 0)',
    wide: path.getBoundingClientRect().width > 0,
  }))
  assert.deepEqual(drawn, { painted: true, wide: true })
  assert.deepEqual(page.problems, [])
  await page.close()
})

// `contrast.layout.test.ts` holds `text-2` on `raised`, the chart's ground, in both themes.
for (const scheme of ['light', 'dark'] as const) {
  test(`Explorer, ${scheme}: os nomes e os valores dos eixos usam o texto secundário da marca`, async () => {
    const bars = EXPLORER_STATES.find((one) => one.name === 'Explorer, o resultado em barras')
    assert.ok(bars)
    const page = await harness.open(bars.path, { viewport: DESKTOP, scheme, replies: bars.replies })
    await bars.settle(page)
    const drawn = await page.locator('figure svg').evaluate((svg) => {
      const probe = document.createElement('span')
      probe.style.color = 'var(--color-text-2)'
      document.body.append(probe)
      const token = getComputedStyle(probe).color
      probe.remove()
      const texts = [...svg.querySelectorAll('text')]
      return {
        token,
        fills: [...new Set(texts.map((text) => getComputedStyle(text).fill))],
        named: texts.some((text) => text.textContent === 'Caio'),
      }
    })
    assert.equal(drawn.named, true)
    assert.deepEqual(drawn.fills, [drawn.token])
    await page.close()
  })
}

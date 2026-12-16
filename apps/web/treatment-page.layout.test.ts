import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, DESKTOP, PHONE, SMALL_PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { withTreatments } from './sweep-treatment-states.ts'

const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

function middle(box: { y: number; height: number }) {
  return box.y + box.height / 2
}

// Criterion 34 with the sweep's own longest state: the treatment has a description and its table a
// hold and a failed test, which the page's header still leaves out (the capture draws none).
for (const width of [DESKTOP.width, 1440, 1920]) {
  test(`as ações do tratamento ficam na linha do nome e do que ele gera em ${width}px`, async () => {
    const page = await harness.open(`/${COMPANY.nickname}/data/treatments/venda`, {
      viewport: { ...DESKTOP, width },
      replies: withTreatments(),
    })
    const title = page.getByRole('heading', { level: 1 })
    await title.waitFor()
    const words = page.locator('[data-slot="page-header-words"]')
    const actions = page.locator('[data-slot="page-header-actions"]')
    const [heading, said, row] = await Promise.all([
      title.boundingBox(),
      words.boundingBox(),
      actions.boundingBox(),
    ])
    assert.ok(heading && said && row, 'the title, its words and the actions are drawn')
    assert.ok(
      Math.abs(middle(said) - middle(row)) <= 1,
      'the actions sit on the middle of the words',
    )
    assert.ok(row.x > heading.x + heading.width, 'the actions sit to the right of the title')
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

// Each list of Tratamentos shows every column on a phone and on a desktop: on a phone a column that
// has no room leaves the table and its fact goes under the name; on a desktop the sweep's longest
// Última, a held run's sentence, wraps. Nothing hides behind a sideways scroll (W31).
const WIDE = { ...DESKTOP, width: 1440 }
const WIDEST = { ...DESKTOP, width: 1920 }
for (const viewport of [PHONE, SMALL_PHONE, DESKTOP, WIDE, WIDEST]) {
  test(`as listas de Tratamentos não escondem colunas em ${viewport.width}px`, async () => {
    const page = await harness.open(`/${COMPANY.nickname}/data/treatments`, {
      viewport,
      replies: withTreatments(),
    })
    await page.getByRole('table').first().waitFor()
    const hidden = await page.getByRole('table').evaluateAll((lists) =>
      lists.map((list) => {
        const box = list.parentElement
        if (!(box instanceof HTMLElement)) throw new Error('the list has no box')
        return box.scrollWidth - box.clientWidth
      }),
    )
    assert.ok(hidden.length > 0, 'the lists are drawn')
    assert.deepEqual(
      hidden.map((one) => Math.max(0, one)),
      hidden.map(() => 0),
    )
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

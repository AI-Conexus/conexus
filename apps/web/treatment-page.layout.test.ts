import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getTreatmentModel,
  listTreatedTables,
  TreatedTables,
  TreatmentModel,
} from '@conexus/hub-api'
import { createHarness, DESKTOP, ok, PHONE, SMALL_PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { MODEL, MODEL_ID, TABLES, withTreatments } from './sweep-treatment-states.ts'

const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

test(`as ações do tratamento ficam ao lado do título e do que ele gera em ${DESKTOP.width}px`, async () => {
  const api = `/api/companies/${COMPANY.id}/data/treated`
  const tables = TABLES.tables.map((one) =>
    one.layer === 'gold' ? { ...one, lastRun: null } : one,
  )
  const page = await harness.open(`/${COMPANY.nickname}/data/treatments/venda`, {
    viewport: DESKTOP,
    replies: {
      ...withTreatments(),
      [`GET ${api}`]: ok(listTreatedTables, TreatedTables.parse({ ...TABLES, tables })),
      [`GET ${api}/models/${MODEL_ID}`]: ok(
        getTreatmentModel,
        TreatmentModel.parse({ ...MODEL, description: '' }),
      ),
    },
  })
  const title = page.getByRole('heading', { level: 1 })
  await title.waitFor()
  const actions = page.locator('[data-slot="page-header-actions"]')
  const [heading, row] = await Promise.all([title.boundingBox(), actions.boundingBox()])
  assert.ok(heading && row, 'the title and the actions are drawn')
  assert.ok(row.y < heading.y + heading.height, 'the actions start beside the title, not under it')
  assert.ok(row.x > heading.x + heading.width, 'the actions sit to the right of the title')
  assert.deepEqual(page.problems, [])
  await page.close()
})

// Each list of Tratamentos shows every column on a phone: a column that has no room leaves the
// table and its fact goes under the name, so nothing hides behind a sideways scroll (W31).
for (const viewport of [PHONE, SMALL_PHONE]) {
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

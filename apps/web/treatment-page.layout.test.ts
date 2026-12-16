import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  getTreatmentModel,
  listTreatedTables,
  TreatedTables,
  TreatmentModel,
} from '@conexus/hub-api'
import { createHarness, DESKTOP, ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { MODEL, MODEL_ID, TABLES, withTreatments } from './sweep-treatment-states.ts'

const harness = createHarness(import.meta.dirname, { scrollbars: 'classic' })
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

function middle(box: { y: number; height: number }) {
  return box.y + box.height / 2
}

test(`a página do tratamento sem descrição alinha as ações ao título em ${DESKTOP.width}px`, async () => {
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
  assert.ok(Math.abs(middle(heading) - middle(row)) <= 1, 'the actions sit on the title line')
  assert.deepEqual(page.problems, [])
  await page.close()
})

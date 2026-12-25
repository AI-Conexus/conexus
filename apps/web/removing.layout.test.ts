import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { unlinkConnection } from '@conexus/hub-api'
import type { Locator, Page } from 'playwright-core'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { connectionOf, connectionPage, connectionsPage } from './sweep-connections.ts'
import { OWNER } from './sweep-replies.ts'

// A link that is being disconnected, in a real browser: its row still opens it and Desligar is
// still under a real pointer (testing T31, card #2336).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const LEAVING = connectionOf({ state: 'REMOVING', testedAt: null, testedBy: null })
const LIST = `/${COMPANY.nickname}/integrations`
const REPLIES = {
  ...OWNER,
  ...connectionsPage(COMPANY.id, true, [LEAVING]),
  ...connectionPage(COMPANY.id, LEAVING),
  [`DELETE /api/companies/${COMPANY.id}/connections/${LEAVING.id}`]: ok(unlinkConnection, {
    revocation: 'NONE',
  }),
}

/** The control is what a pointer at its centre hits, then it is clicked without `force`. */
async function press(page: Page, control: Locator) {
  await control.waitFor()
  // A page's view transition answers every point with the root until it ends.
  await page.waitForFunction(
    (one) => {
      if (one === null) return false
      const box = one.getBoundingClientRect()
      const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return at !== null && one.contains(at)
    },
    await control.elementHandle(),
    { timeout: 5_000 },
  )
  await control.click()
}

for (const viewport of [DESKTOP, PHONE]) {
  test(`a ligação "Desligando" abre pela linha e Desliga de novo por um ponteiro em ${viewport.width}px`, async () => {
    const page = await harness.open(LIST, { viewport, replies: REPLIES })
    await page.getByText('Desligando').waitFor()
    await press(page, page.getByRole('link', { name: LEAVING.name }))
    await page.getByText('O desligamento ainda não terminou.', { exact: false }).waitFor()

    await press(page, page.getByRole('button', { name: 'Mais ações' }))
    await press(page, page.getByRole('menuitem', { name: 'Desligar' }))
    const dialog = page.getByRole('alertdialog')
    await press(page, dialog.getByRole('button', { name: 'Desligar' }))

    await page.waitForURL(`**${LIST}`)
    assert.equal(page.seen.filter((one) => one.method === 'DELETE').length, 1)
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

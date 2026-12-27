import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { unlinkConnection } from '@conexus/contracts'
import { createHarness, DESKTOP, ok, PHONE } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'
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
const LIST = `/${COMPANY.nickname}/data/sources`
const REPLIES = {
  ...OWNER,
  ...connectionsPage(COMPANY.id, true, [LEAVING]),
  ...connectionPage(COMPANY.id, LEAVING),
  [`DELETE /api/companies/${COMPANY.id}/connections/${LEAVING.id}`]: ok(unlinkConnection, {
    revocation: 'NONE',
  }),
}

for (const viewport of [DESKTOP, PHONE]) {
  test(`a ligação "Desligando" abre pela linha e Desliga de novo por um ponteiro em ${viewport.width}px`, async () => {
    const page = await harness.open(LIST, { viewport, replies: REPLIES })
    await page.getByText('Desligando').waitFor()
    await pointAndClick(page, page.getByRole('link', { name: LEAVING.name }))
    await page.getByText('O desligamento ainda não terminou.', { exact: false }).waitFor()

    await pointAndClick(page, page.getByRole('button', { name: 'Mais ações' }))
    await pointAndClick(page, page.getByRole('menuitem', { name: 'Desligar' }))
    const dialog = page.getByRole('alertdialog')
    await pointAndClick(page, dialog.getByRole('button', { name: 'Desligar' }))

    await page.waitForURL(`**${LIST}`)
    assert.equal(page.seen.filter((one) => one.method === 'DELETE').length, 1)
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

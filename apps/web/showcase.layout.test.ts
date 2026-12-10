import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { after, before, test } from 'node:test'
import { createHarness, DESKTOP, PHONE, SMALL_PHONE } from './layout-harness.ts'

// The showcase page (pieces.html) holds every piece of components/, under the Hub's policy in a real browser.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
})

/** The `.tsx` files of components/ and its folders that the showcase must hold, by name, tests and the showcase itself apart. */
function uiPieces(): string[] {
  return readdirSync(join(import.meta.dirname, 'src', 'components'), {
    recursive: true,
    encoding: 'utf8',
  })
    .map((file) => file.replaceAll('\\', '/'))
    .filter(
      (file) =>
        file.endsWith('.tsx') && !file.endsWith('.test.tsx') && !file.startsWith('showcase/'),
    )
    .map((file) => basename(file))
    .sort()
}

test('toda peça de components/ tem entrada na vitrine', async () => {
  const page = await harness.open('/pieces', { viewport: DESKTOP, replies: {} })
  await page.locator('[data-file]').first().waitFor()
  const shown = await page
    .locator('[data-file]')
    .evaluateAll((all) => all.map((one) => one.getAttribute('data-file') ?? '').sort())
  const files = uiPieces()
  assert.deepEqual(
    files.filter((file) => !shown.includes(file)),
    [],
    'a piece of components/ has no entry in the showcase',
  )
  assert.deepEqual(
    shown.filter((file) => !files.includes(file)),
    [],
    'an entry of the showcase names no file of components/',
  )
  await page.close()
})

for (const scheme of ['light', 'dark'] as const) {
  for (const viewport of [DESKTOP, PHONE, SMALL_PHONE]) {
    test(`a vitrine sob a política do Hub, no tema ${scheme}, a ${viewport.width}px: sem erro, sem violação, sem rolagem lateral`, async () => {
      const page = await harness.open('/pieces', { viewport, replies: {}, scheme })
      await page.locator('[data-file]').first().waitFor()
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), viewport.width)
      assert.deepEqual(page.problems, [])
      await page.close()
    })
  }
}

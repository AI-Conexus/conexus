import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { atRest } from './at-rest.ts'
import type { Replies, Viewport } from './layout-harness.ts'
import { createHarness, DESKTOP, PHONE } from './layout-harness.ts'
import { central, companies } from './sweep-replies.ts'

// A rail label too long for the 72px tile wraps to a second line and keeps its margins; no tile's
// font is squeezed (card #2045, rail-tile in DESIGN.md), in a real browser.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const HOUSE = companies([{ name: 'Empresa Teste', role: 'owner' }], false)

function open(path: string, viewport: Viewport, replies: Replies) {
  return harness.open(path, { viewport, replies })
}

for (const [path, replies, label] of [
  ['/', HOUSE, 'Ajustes'],
  ['/operations/clients/new', central('NONE'), 'Estado do Conexus'],
] as const) {
  for (const viewport of [DESKTOP, PHONE]) {
    test(`o rótulo ${label} cabe no trilho, em duas linhas se for longo, a ${viewport.width}px`, async () => {
      const page = await open(path, viewport, replies)
      if (viewport === PHONE) await page.getByRole('button', { name: 'Abrir navegação' }).click()
      const tile = page.getByRole('link', { name: label, exact: true })
      await tile.waitFor()
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      await atRest(page)
      const margins = await tile.evaluate((element) => {
        const label = element.querySelector('span:last-child')
        if (!label) throw new Error('missing rail label')
        const text = document.createRange()
        text.selectNodeContents(label)
        const glyphs = text.getBoundingClientRect()
        const tile = element.getBoundingClientRect()
        return [glyphs.left - tile.left, tile.right - glyphs.right]
      })
      assert.ok(
        margins.every((margin) => margin >= 3),
        `rail label margins: ${margins}`,
      )
      const lines = await tile.evaluate((element) => {
        const label = element.querySelector('span:last-child')
        if (!label) throw new Error('missing rail label')
        return (
          label.getClientRects().length &&
          Math.round(
            label.getBoundingClientRect().height / parseFloat(getComputedStyle(label).lineHeight),
          )
        )
      })
      assert.ok(lines >= 1 && lines <= (label === 'Ajustes' ? 1 : 2), `rail label lines: ${lines}`)
      // Never squeezed: every name in the rail keeps the `eyebrow` size (12px) and no transform.
      const squeezed = await page.evaluate(() =>
        [...document.querySelectorAll('[data-slot="rail-icon"] + span')]
          .map((name) => {
            const style = getComputedStyle(name)
            return { text: name.textContent, transform: style.transform, size: style.fontSize }
          })
          .filter(({ transform, size }) => transform !== 'none' || size !== '12px'),
      )
      assert.deepEqual(squeezed, [], 'a rail label is squeezed')
      await page.close()
    })
  }
}

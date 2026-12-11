import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { createHarness, PHONE, SMALL_PHONE } from './layout-harness.ts'
import { STATES } from './sweep-states.ts'

// A phone's browser zooms the page into a text field whose text is under 16px, and the person then
// drags the page both ways to read it. Every state the sweep knows, at 390px and at 320px. A
// select's trigger is such a field: it answers to the same 16px (design V18).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(() => harness.stop())

describe('campos de texto no celular', { concurrency: 4 }, () => {
  for (const state of STATES) {
    for (const viewport of [PHONE, SMALL_PHONE]) {
      test(`${state.name}, ${viewport.width}px: nenhum campo de texto abaixo de 16px`, async () => {
        const page = await harness.open(state.path, {
          viewport,
          replies: state.replies,
          userAgent: state.userAgent,
        })
        await state.settle(page)
        const small = await page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(
              'textarea, [data-slot=select-trigger], input:not([type=checkbox], [type=radio], [type=file], [type=hidden], [type=range])',
            ),
          ]
            // Base UI keeps a hidden input for a select's or a slider's value, out of the Tab order.
            .filter((field) => field.tabIndex >= 0 && field.getAttribute('aria-hidden') !== 'true')
            .map((field) => ({
              field: field.getAttribute('aria-label') ?? field.id ?? field.outerHTML.slice(0, 60),
              size: Number.parseFloat(getComputedStyle(field).fontSize),
            }))
            .filter((one) => one.size < 16),
        )
        assert.deepEqual(small, [])
        await page.close()
      })
    }
  }
})

test('a busca aberta no celular tem o campo de texto de 16px', async () => {
  for (const viewport of [PHONE, SMALL_PHONE]) {
    const state = STATES.find((one) => one.name === 'Início do membro, sem app na lista')
    if (state === undefined) throw new Error('the member Início state is gone')
    const page = await harness.open(state.path, { viewport, replies: state.replies })
    await state.settle(page)
    await page.keyboard.press('Control+k')
    const field = page.getByPlaceholder('Buscar ou ir para…')
    await field.waitFor()
    assert.equal(await field.evaluate((one) => getComputedStyle(one).fontSize), '16px')
    await page.close()
  }
})

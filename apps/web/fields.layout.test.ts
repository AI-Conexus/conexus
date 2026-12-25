import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, PHONE, SMALL_PHONE } from './layout-harness.ts'
import { STATES } from './sweep-states.ts'

// The search opens over a screen, so no state of the sweep shows its field; the 16px of every
// other phone field is the sweep's (sweep.test.ts, design V18).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(() => harness.stop())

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

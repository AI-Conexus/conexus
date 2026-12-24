import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, ZOOMED_PHONE } from './layout-harness.ts'
import { DATA_STATES } from './sweep-data-states.ts'
import { QUERIES_STATES } from './sweep-queries-states.ts'
import { TREATMENT_STATES } from './sweep-treatment-states.ts'

// Dados at 200% zoom on a phone, 195 px: nothing scrolls sideways (design V18, card #2290). The
// code editor's own text is not measured: it scrolls inside its box.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const NAMED = [
  'Dados, a Visão geral com a contagem dos apps',
  'Dados, a Visão geral com o que espera o sim',
  'Dados, a raiz do Catálogo com um app indisponível',
  'Dados, a raiz do Catálogo',
  'Dados, Tratamentos com a proposta à espera',
  'Consultas, a página em branco',
  'Consultas, uma salva aberta com o resultado na grade',
]
const STATES = [...DATA_STATES, ...TREATMENT_STATES, ...QUERIES_STATES]

for (const name of NAMED) {
  test(`${name}: a ${ZOOMED_PHONE.width}px não rola de lado`, async () => {
    const state = STATES.find((one) => one.name === name)
    assert.ok(state, `no sweep state "${name}"`)
    const page = await harness.open(state.path, { viewport: ZOOMED_PHONE, replies: state.replies })
    await state.settle(page)
    const wide = await page.evaluate(() => {
      const scrolls = [...document.querySelectorAll<HTMLElement>('body *')].filter(
        (one) =>
          ['auto', 'scroll'].includes(getComputedStyle(one).overflowX) &&
          one.scrollWidth > one.clientWidth + 1 &&
          // The result grid and the code are read sideways, as a table of many columns is.
          !one.matches('textarea, pre') &&
          one.querySelector('[role=grid], [data-slot=grid-foot]') === null &&
          !one.matches('[role=grid]') &&
          one.closest('[data-slot=grid]') === null,
      )
      return {
        page: document.documentElement.scrollWidth,
        inside: scrolls.map((one) => `${one.tagName} ${one.className} ${one.scrollWidth}`),
      }
    })
    assert.deepEqual(wide, { page: ZOOMED_PHONE.width, inside: [] })
    await page.close()
  })
}

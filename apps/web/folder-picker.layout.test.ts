import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, DESKTOP } from './layout-harness.ts'
import { FOLDER_STATES } from './sweep-folder-states.ts'

// The folder picker of Mover and Nova pasta, as the approved prototype draws it (E5 A): a box
// around the choices, and the chosen row raised in it (QA of G1, finding 6).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

test('o seletor de pasta tem a sua caixa, e a linha escolhida se destaca nela', async () => {
  const state = FOLDER_STATES.find((one) => one.name === 'Dados, Mover com quem lê e o alcance')
  assert.ok(state, 'no sweep state for Mover')
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  await state.settle(page)
  const drawn = await page.getByRole('radiogroup', { name: 'Para onde' }).evaluate((group) => {
    const chosen = group.querySelector('[role=radio][aria-checked=true]')?.parentElement
    const other = group.querySelector('[role=radio][aria-checked=false]')?.parentElement
    const dialog = group.closest('[role=dialog]')
    if (!chosen || !other || !dialog) throw new Error('the picker, its rows and its dialog')
    function paint(element: Element) {
      return getComputedStyle(element).backgroundColor
    }
    return {
      boxed: paint(group) !== paint(dialog),
      chosenRaised: paint(chosen) !== paint(group) && getComputedStyle(chosen).boxShadow !== 'none',
      otherFlat: getComputedStyle(other).boxShadow === 'none',
    }
  })
  assert.deepEqual(drawn, { boxed: true, chosenRaised: true, otherFlat: true })
  assert.deepEqual(page.problems, [])
  await page.close()
})

test('a janela de mover abre a lista na primeira linha, sem cortá-la', async () => {
  const state = FOLDER_STATES.find((one) => one.name === 'Dados, Mover com quem lê e o alcance')
  assert.ok(state, 'no sweep state for Mover')
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  await state.settle(page)
  const group = page.getByRole('radiogroup', { name: 'Para onde' })
  const first = await group.evaluate((list) => {
    const row = list.querySelector('[role=radio]')?.parentElement
    if (!row) throw new Error('the first row of the picker')
    const box = list.getBoundingClientRect()
    const at = row.getBoundingClientRect()
    return { scrolled: list.scrollTop, hidden: at.top < box.top }
  })
  assert.deepEqual(first, { scrolled: 0, hidden: false })
  await page.close()
})

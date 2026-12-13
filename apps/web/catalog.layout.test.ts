import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createHarness, PHONE } from './layout-harness.ts'
import { FOLDER_STATES } from './sweep-folder-states.ts'

// The Catálogo at 390 px: the tree opens over the page from "Ver a árvore do catálogo", and the page
// does not scroll sideways (criterion 12 of the Dados card).
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

test('a 390 px, o botão abre a árvore por cima e a página não rola de lado', async () => {
  const state = FOLDER_STATES.find((one) => one.name === 'Dados, uma pasta da Prata com tabelas')
  assert.ok(state, 'no sweep state for a Silver folder')
  const root = state.path.split('?')[0] ?? state.path
  const page = await harness.open(root, { viewport: PHONE, replies: state.replies })
  await page.getByRole('button', { name: 'Ver a árvore do catálogo' }).click()
  await page.getByRole('searchbox', { name: 'Buscar no catálogo' }).waitFor()
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  )
  assert.equal(sideways, false)
  assert.deepEqual(page.problems, [])
  await page.close()
})

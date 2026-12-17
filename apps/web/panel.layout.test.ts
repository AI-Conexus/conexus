import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Page } from 'playwright-core'
import { atRest } from './at-rest.ts'
import { createHarness, DESKTOP, touching } from './layout-harness.ts'
import type { State } from './sweep-kit.ts'
import { STATES } from './sweep-states.ts'

// The Dados panel drawn from its declaration (card #2265 U2, criterion 7), in a real browser:
// every place's line is a row, 32 px for the pointer and 44 px for the finger, and the label of
// the open place's block lights.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

function stateOf(name: string): State {
  const state = STATES.find((one) => one.name === name)
  if (state === undefined) throw new Error(`the state "${name}" is gone`)
  return state
}

async function opened(state: State, hasTouch = false): Promise<Page> {
  const page = await harness.open(state.path, {
    viewport: DESKTOP,
    replies: state.replies,
    hasTouch,
  })
  if (hasTouch) await touching(page)
  await state.settle(page)
  await page.getByRole('navigation', { name: 'Dados' }).getByText('Governar').waitFor()
  await atRest(page)
  return page
}

/** The height of each line of the panel, by its name. */
function heightsOf(page: Page) {
  return page
    .getByRole('navigation', { name: 'Dados' })
    .locator('[data-slot=sidebar-menu-item] > [data-slot=sidebar-menu-button]')
    .evaluateAll((lines) =>
      Object.fromEntries(
        lines.map((line) => [line.textContent?.trim(), line.getBoundingClientRect().height]),
      ),
    )
}

const OVERVIEW = stateOf('Dados, a Visão geral com o que espera o sim')
const NAMES = [
  'Nova conversa',
  'Visão geral',
  'Fontes',
  'Execuções',
  'Consultas',
  'Conhecimento',
  'Linhagem',
  'Registro de leituras',
  'Permissões',
]

for (const [pointer, row, touch] of [
  ['o ponteiro', 32, false],
  ['o dedo', 44, true],
] as const) {
  test(`cada linha do painel de Dados tem ${row} px para ${pointer}, planejada ou não (critério 7)`, async () => {
    const page = await opened(OVERVIEW, touch)
    const heights = await heightsOf(page)
    for (const name of NAMES) assert.equal(heights[name], row, name)
    await page.close()
  })
}

test('o título do bloco do lugar aberto se acende em tinta, a do lugar atual, os outros não (critério 7)', async () => {
  const page = await opened(stateOf('Dados, Tratamentos com a proposta à espera'))
  const labels = await page
    .getByRole('navigation', { name: 'Dados' })
    .locator('[data-slot=sidebar-group-label]')
    .evaluateAll((all) =>
      all.map((label) => [label.textContent, getComputedStyle(label).color] as const),
    )
  const lit = labels.filter(([name]) => name === 'Transformar').map(([, color]) => color)
  const quiet = new Set(labels.filter(([name]) => name !== 'Transformar').map(([, c]) => c))
  assert.equal(quiet.size, 1, 'the other labels share one colour')
  assert.notEqual(lit[0], [...quiet][0], 'the open block lights')
  await page.close()
})

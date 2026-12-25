import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Locator } from 'playwright-core'
import { createHarness, DESKTOP, failure, PHONE } from './layout-harness.ts'
import { TABLE_PARITY_STATES } from './parity-table-states.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { FOLDER_STATES, TABLE } from './sweep-folder-states.ts'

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

test('uma pasta recusada não tira a lista de quem anda nela com as setas', async () => {
  const state = FOLDER_STATES.find((one) => one.name === 'Dados, Mover com quem lê e o alcance')
  assert.ok(state, 'no sweep state for Mover')
  const reach = `GET /api/companies/${COMPANY.id}/lake-layers/silver/tables/sankhya__notas/move-reach`
  const replies = { ...state.replies, [reach]: failure('LAKE_TABLE_NAME_TOO_LONG') }
  const page = await harness.open(state.path, { viewport: DESKTOP, replies })
  // Not the state's own settle: it waits for the reach, which is what is refused here.
  await pointer(page.getByRole('button', { name: 'Mais ações de silver.sankhya__notas' }))
  await pointer(page.getByRole('menuitem', { name: 'Mover para outra pasta' }))
  const dialog = page.getByRole('dialog', { name: 'Mover tabela' })
  await dialog.getByRole('radio', { checked: true }).waitFor()
  const radios = dialog.getByRole('radio')
  async function chosen() {
    return radios.evaluateAll((all) => all.findIndex((one) => one.matches(':focus')))
  }
  await dialog.getByRole('radio', { checked: true }).focus()
  const before = await chosen()
  await page.keyboard.press('ArrowDown')
  await dialog.getByRole('alert').waitFor()
  await page.keyboard.press('ArrowDown')
  assert.equal(await chosen(), (before + 2) % (await radios.count()))
  assert.equal(await dialog.getByRole('button', { name: 'Mover', exact: true }).isDisabled(), true)
  await page.close()
})

/** A real click, and before it proof that the pointer at the control's middle reaches it (T31). */
async function pointer(control: Locator) {
  await control.scrollIntoViewIfNeeded()
  const reached = await control.evaluate((element) => {
    const box = element.getBoundingClientRect()
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    return element.contains(hit)
  })
  assert.ok(reached, `something covers ${control}`)
  await control.click()
}

for (const viewport of [DESKTOP, PHONE]) {
  test(`em ${viewport.width}px o ponteiro leva uma tabela à pasta vazia e sai da recusa`, async () => {
    const state = FOLDER_STATES.find(
      (one) => one.name === 'Dados, Escolher a tabela para a pasta vazia',
    )
    assert.ok(state, 'no sweep state for the table picker')
    const replies = {
      ...state.replies,
      [`POST ${TABLE}/move`]: failure('LAKE_TABLE_MOVE_TREATING'),
    }
    const page = await harness.open(state.path, { viewport, replies })
    await state.settle(page)
    const picker = page.getByRole('dialog', { name: 'Escolher a tabela' })
    await pointer(picker.getByRole('button', { name: 'Cancelar' }))
    await picker.waitFor({ state: 'hidden' })
    // The empty folder's own row in the tree, selected: it stays on the folder.
    const address = page.url()
    if (viewport === PHONE)
      await page.getByRole('button', { name: 'Ver a árvore do catálogo' }).click()
    await pointer(page.getByRole('link', { name: /^regiao_com_o_nome/ }))
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(page.url(), address)
    await pointer(page.getByRole('button', { name: 'Mover uma tabela para cá' }))
    await pointer(picker.getByRole('radio', { name: 'silver.sankhya__notas' }))
    await pointer(picker.getByRole('button', { name: 'Continuar' }))
    const mover = page.getByRole('dialog', { name: 'Mover tabela' })
    await pointer(mover.getByRole('button', { name: 'Mover', exact: true }))
    await mover.getByText('Não dá para mover agora.').waitFor()
    await pointer(mover.getByRole('button', { name: 'Entendi' }))
    await mover.waitFor({ state: 'hidden' })
    await page.close()
  })
}

for (const viewport of [DESKTOP, PHONE]) {
  test(`em ${viewport.width}px o "Abrir" da recusa leva ao tratamento`, async () => {
    const state = TABLE_PARITY_STATES.find((one) => one.name === 'Paridade, mover recusado')
    assert.ok(state, 'no parity state for the refused move')
    // The treatment's page is another test's: here its reads only need an answer.
    const gold = `GET /api/companies/${COMPANY.id}/lake-layers/gold/tables/vendas__vendas_do_dia`
    const replies = {
      ...state.replies,
      [gold]: failure('NOT_FOUND'),
      [`${gold}/moved-to`]: failure('NOT_FOUND'),
    }
    const page = await harness.open(state.path, { viewport: DESKTOP, replies })
    await state.settle(page)
    await page.setViewportSize(viewport)
    await pointer(page.getByRole('link', { name: 'Abrir gold.vendas__vendas_do_dia' }))
    await page.waitForURL(/\/data\/gold\/vendas__vendas_do_dia$/)
    await page.close()
  })
}

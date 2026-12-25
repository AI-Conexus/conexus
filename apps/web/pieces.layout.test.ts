import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Locator, Page } from 'playwright-core'
import { atRest } from './at-rest.ts'
import { createHarness, DESKTOP, PHONE, reachOf, touching } from './layout-harness.ts'
import { STATES } from './sweep-states.ts'

// Every piece of components/ on its showcase page (pieces.html), under the Hub's policy in a real browser.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

function open(path: string) {
  return harness.open(path, { viewport: DESKTOP, replies: {} })
}

/** One piece's block on the page, in its light band. */
function piece(page: Page, file: string): Locator {
  return page.locator(`[data-file="${file}"] [data-band=light]`)
}

test('as peças sob a política do Hub: nenhum erro nem violação, arrastar o controle incluído', async () => {
  const page = await open('/pieces')
  await piece(page, 'tabs.tsx').getByRole('tab', { name: 'Projeto' }).click()
  await piece(page, 'collapsible.tsx').getByRole('button', { name: 'Detalhes' }).click()
  await piece(page, 'popover.tsx').getByRole('button', { name: 'Raciocínio' }).click()
  const popup = page.locator('[data-slot=popover-content]')
  const level = popup.getByRole('slider', { name: 'Raciocínio' })
  assert.equal(await level.getAttribute('aria-valuenow'), '3')
  const track = await popup.locator('[data-slot=slider-track]').boundingBox()
  assert.ok(track, 'the slider is not laid out')
  await page.mouse.move(track.x + track.width * 0.75, track.y + track.height / 2)
  await page.mouse.down()
  await page.mouse.move(track.x + track.width * 0.25, track.y + track.height / 2, { steps: 5 })
  await page.mouse.up()
  assert.equal(await level.getAttribute('aria-valuenow'), '1', 'dragging the thumb moved the level')
  await page.keyboard.press('End')
  assert.equal(await level.getAttribute('aria-valuenow'), '4')
  await page.keyboard.press('Escape')
  await piece(page, 'combobox.tsx').getByRole('combobox', { name: 'Modelo' }).first().click()
  await page.getByRole('option', { name: 'Claude Opus 4.5' }).waitFor()
  await page.keyboard.press('Escape')
  await piece(page, 'tooltip.tsx').getByRole('button', { name: 'Enviar' }).hover()
  await page.locator('[data-slot=tooltip-content]').waitFor()
  assert.deepEqual(page.problems, [])
  await page.close()
})

// The lit ipê and the one ink on it (design V5).
const LIT = {
  light: 'linear-gradient(135deg, rgb(245, 171, 14), rgb(255, 212, 69))',
  dark: 'linear-gradient(135deg, rgb(240, 173, 39), rgb(255, 215, 102))',
}
const ON_LIT = 'rgb(31, 22, 0)'

function within(page: Page, file: string, band: 'light' | 'dark'): Locator {
  return page.locator(`[data-file="${file}"] [data-band=${band}]`)
}

function fillOf(locator: Locator): Promise<string[]> {
  return locator.evaluate((element) => {
    const style = getComputedStyle(element)
    return [style.backgroundImage, style.color]
  })
}

test('o ipê acende só o que está ligado', async () => {
  const page = await open('/pieces')
  for (const band of ['light', 'dark'] as const) {
    const lit = [LIT[band], ON_LIT]
    const buttons = within(page, 'button.tsx', band).locator('[data-slot=button]')
    assert.deepEqual(await fillOf(buttons.first()), lit, `${band}: the primary button`)
    const switches = within(page, 'switch.tsx', band).getByRole('switch')
    assert.deepEqual(await fillOf(switches.first()), lit, `${band}: the switch that is on`)
    const boxes = within(page, 'checkbox.tsx', band).getByRole('checkbox')
    assert.deepEqual(await fillOf(boxes.first()), lit, `${band}: the checkbox that is on`)
    assert.equal(
      await boxes
        .first()
        .locator('svg')
        .evaluate((icon) => getComputedStyle(icon).color),
      ON_LIT,
      `${band}: the check`,
    )
    // What is off, a resting action and every pinned state of one (hover, focus, active) stay unlit.
    for (const rest of [switches, boxes, buttons]) {
      assert.ok((await rest.count()) > 1, `${band}: the showcase has no piece at rest`)
      const fills = await rest.evaluateAll((all) =>
        all.slice(1).map((element) => getComputedStyle(element).backgroundImage),
      )
      assert.deepEqual([...new Set(fills)], ['none'], `${band}: a piece at rest is lit`)
    }
  }
  // A title is ink or secondary ink, never a hue: each of its channels is the same.
  const titles = await page.locator('h1, h2, h3').evaluateAll((all) =>
    all
      .map((title) => {
        const style = getComputedStyle(title)
        return `${style.color} ${style.backgroundImage}`
      })
      .filter((painted) => !/^rgb\((\d+), \1, \1\) none$/.test(painted)),
  )
  assert.deepEqual(titles, [], 'a title takes the ipê')
  await page.close()
})

for (const [reducedMotion, moves] of [
  ['no-preference', true],
  ['reduce', false],
] as const) {
  test(`a marca trabalhando ${moves ? 'se mexe' : 'fica parada com prefers-reduced-motion'}`, async () => {
    const page = await open('/pieces')
    await page.emulateMedia({ reducedMotion })
    const mark = page.locator('svg[width="48"]').first()
    const offsets = new Set<string>()
    for (let frame = 0; frame < 6; frame++) {
      await page.evaluate((at) => {
        for (const one of document.getAnimations()) {
          one.pause()
          one.currentTime = at
        }
      }, frame * 150)
      offsets.add(
        await mark
          .locator('path')
          .first()
          .evaluate((piece) => getComputedStyle(piece).transform),
      )
    }
    assert.equal(offsets.size > 1, moves)
    await page.close()
  })
}

test('no celular as ações do cabeçalho ficam embaixo do título; no computador, ao lado', async () => {
  for (const viewport of [PHONE, DESKTOP]) {
    const page = await harness.open('/pieces', { viewport, replies: {} })
    const header = piece(page, 'page-header.tsx')
      .locator('[data-slot=page-header]', { hasText: 'Cadastrar cliente' })
      .first()
    const words = await header.locator('[data-slot=page-header-words]').boundingBox()
    const actions = await header.locator('[data-slot=page-header-actions]').boundingBox()
    assert.ok(words && actions, 'the header is not laid out')
    assert.equal(
      actions.y >= words.y + words.height,
      viewport === PHONE,
      `the actions at ${viewport.width}px`,
    )
    await page.close()
  }
})

test('a página de objeto e a lista de camada, no computador e no celular', async () => {
  for (const viewport of [DESKTOP, PHONE]) {
    const page = await harness.open('/pieces', { viewport, replies: {} })
    const object = piece(page, 'object-page.tsx')
    await object.getByRole('tab', { name: 'Colunas' }).click()
    await object.getByText('O nome e o tipo de cada coluna.').waitFor()
    const list = piece(page, 'layer-list.tsx')
    const link = list.getByRole('link', { name: 'clientes' })
    assert.equal(await link.getAttribute('href'), '/')
    await list.getByText('Nenhuma tabela ainda.').waitFor()
    await page.close()
  }
})

test('a escala dos botões, no computador e no celular', async () => {
  for (const viewport of [DESKTOP, PHONE]) {
    const page = await harness.open('/pieces', { viewport, replies: {} })
    const sizes = await Promise.all(
      [
        piece(page, 'button.tsx').getByRole('button', { name: 'Salvar', exact: true }).first(),
        piece(page, 'button.tsx').getByRole('button', { name: 'Pequeno', exact: true }).first(),
        piece(page, 'button.tsx').getByRole('button', { name: 'Ícone', exact: true }).first(),
        piece(page, 'button.tsx')
          .getByRole('button', { name: 'Ícone pequeno', exact: true })
          .first(),
      ].map((each) =>
        each.evaluate((button) => {
          const box = button.getBoundingClientRect()
          return [box.height, getComputedStyle(button).fontSize]
        }),
      ),
    )
    const [padrao, pequeno] = sizes
    assert.deepEqual(padrao, [32, '13px'], `default at ${viewport.width}px`)
    assert.deepEqual(pequeno, [28, '13px'], `sm at ${viewport.width}px`)
    const icons = await Promise.all(
      ['Ícone', 'Ícone pequeno'].map((name) =>
        piece(page, 'button.tsx')
          .getByRole('button', { name, exact: true })
          .first()
          .evaluate((button) => [
            button.getBoundingClientRect().width,
            button.getBoundingClientRect().height,
          ]),
      ),
    )
    assert.deepEqual(
      icons,
      [
        [32, 32],
        [28, 28],
      ],
      `icon at ${viewport.width}px`,
    )
    await page.close()
  }
})

test('a medida: itens de menu e linhas da barra de 32 px, campos de 32 px no computador e 44 no celular', async () => {
  // The member's Início lists conversations, none in the sweep; a Projeto's sidebar lists its places.
  const home = STATES.find((each) => each.name === 'Projeto, Sobre do membro')
  assert.ok(home, 'the sweep lacks the member in a Projeto')
  for (const viewport of [DESKTOP, PHONE]) {
    const page = await harness.open('/pieces', { viewport, replies: {} })
    const field = await piece(page, 'input.tsx')
      .getByRole('textbox', { name: 'Campo' })
      .first()
      .boundingBox()
    const drawn = viewport === PHONE ? 44 : 32
    assert.equal(field?.height, drawn, `a field at ${viewport.width}px`)
    await page.close()
  }
  const page = await harness.open(home.path, { viewport: DESKTOP, replies: home.replies })
  await home.settle(page)
  const rows = await page
    .locator('[data-slot=sidebar-menu-item] > a')
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))
  assert.ok(rows.length > 0, 'the sidebar has no rows')
  assert.ok(rows.includes(32), 'no sidebar row is 32 px')
  assert.ok(!rows.includes(34), 'a sidebar row is still 34 px')
  await page.getByRole('button', { name: /^Conta de / }).click()
  await atRest(page)
  const item = await page.getByRole('menuitem', { name: 'Sair do Conexus' }).boundingBox()
  assert.equal(item?.height, 32, 'a menu item is not 32 px')
  await page.close()
})

test('o toque alcança 44 × 44 sem desenhar o botão maior', async () => {
  const page = await harness.open('/pieces', { viewport: PHONE, replies: {} })
  await touching(page)
  for (const name of ['Salvar', 'Pequeno', 'Ícone', 'Ícone pequeno']) {
    const button = piece(page, 'button.tsx').getByRole('button', { name, exact: true }).first()
    const box = await button.boundingBox()
    const reach = await reachOf(button)
    assert.ok(box, `${name} is not laid out`)
    assert.ok(box.height <= 32, `${name} is drawn larger under touch: ${box.height}`)
    assert.ok(box.height + reach.up + reach.down >= 44, `${name} reaches less than 44 high`)
    assert.ok(box.width + reach.left + reach.right >= 44, `${name} reaches less than 44 wide`)
  }
  await page.close()
})

test('o celular desenhado da Prévia mede 390', async () => {
  const state = STATES.find((each) => each.name === 'Projeto, Prévia no Celular')
  assert.ok(state, 'the sweep lacks the Prévia no Celular')
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  await state.settle(page)
  await page.getByRole('button', { name: 'Celular', exact: true, pressed: true }).waitFor()
  const frame = await page.locator('iframe').first().boundingBox()
  assert.equal(frame?.width, 390, 'the drawn phone is not 390 wide')
  await page.close()
})

test('num toque as linhas e os itens têm 44 px; com o mouse ficam em 32 (V58)', async () => {
  // The member's Início lists conversations, none in the sweep; a Projeto's sidebar lists its places.
  const home = STATES.find((each) => each.name === 'Projeto, Sobre do membro')
  assert.ok(home, 'the sweep lacks the member in a Projeto')
  const page = await harness.open(home.path, { viewport: DESKTOP, replies: home.replies })
  await home.settle(page)
  await page.getByRole('button', { name: /^Conta de / }).click()
  await touching(page)
  await atRest(page)
  const rows = await page
    .locator('[data-slot=sidebar-menu-item] > a')
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))
  assert.ok(rows.length > 0, 'the sidebar has no rows')
  assert.ok(rows.includes(44), 'no sidebar row is 44 px under touch')
  assert.ok(!rows.includes(32), 'a sidebar row stayed 32 px under touch')
  const item = await page.getByRole('menuitem', { name: 'Sair do Conexus' }).boundingBox()
  assert.equal(item?.height, 44, 'a menu item is not 44 px under touch')
  await page.close()

  const mouse = await harness.open(home.path, { viewport: DESKTOP, replies: home.replies })
  await home.settle(mouse)
  const fine = await mouse
    .locator('[data-slot=sidebar-menu-item] > a')
    .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height))
  assert.ok(fine.includes(32), 'no sidebar row is 32 px with a mouse')
  assert.ok(!fine.includes(44), 'a sidebar row is 44 px with a mouse')
  await mouse.getByRole('button', { name: /^Conta de / }).click()
  await atRest(mouse)
  const fineItem = await mouse.getByRole('menuitem', { name: 'Sair do Conexus' }).boundingBox()
  assert.equal(fineItem?.height, 32, 'a menu item is not 32 px with a mouse')
  await mouse.close()

  const rail = await harness.open(home.path, {
    viewport: { width: 800, height: 900 },
    replies: home.replies,
  })
  await home.settle(rail)
  const column = rail.locator('[data-slot=sidebar-rail-column]')
  const tile = column.getByRole('link', { name: 'Início', exact: true })
  await tile.waitFor()
  const fineBox = await tile.boundingBox()
  assert.equal(fineBox?.height, 50, 'the collapsed rail has no 50 px tile with a mouse')
  assert.equal(
    await rail.locator('[data-sidebar=sidebar]').evaluate((one) => getComputedStyle(one).display),
    'none',
    'the list is not collapsed below 1024 px',
  )
  await touching(rail)
  const reach = await reachOf(tile)
  const touchBox = await tile.boundingBox()
  assert.equal(touchBox?.height, 50, 'a collapsed rail tile changed size under touch')
  assert.ok(
    (touchBox?.height ?? 0) + reach.up + reach.down >= 44 &&
      (touchBox?.width ?? 0) + reach.left + reach.right >= 44,
    'a collapsed rail tile reaches less than 44 under touch',
  )
  await rail.close()
})

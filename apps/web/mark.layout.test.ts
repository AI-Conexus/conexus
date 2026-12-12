import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Locator } from 'playwright-core'
import { atRest } from './at-rest.ts'
import { owner } from './frame-replies.ts'
import type { Replies, Viewport } from './layout-harness.ts'
import { createHarness, DESKTOP, PHONE, touching } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { PROJECT_ID } from './sweep-replies.ts'

// The Conexus mark at the top of the rail, the link to Início, and its collapse button (choice M A):
// at rest only the mark; the button takes its place near the pointer or on the keyboard, open and
// collapsed alike (card #2045, criteria 1, 2, 17 and 18), in a real browser.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const PROJECT = `/${COMPANY.nickname}/projects/${PROJECT_ID}`
const MARK = 'Conexus, ir ao Início'

function open(path: string, viewport: Viewport, replies: Replies) {
  return harness.open(path, { viewport, replies })
}

/** A computed style of an element, read once the page is at rest. */
async function styleOf(locator: Locator, property: string): Promise<string> {
  return await locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  )
}

/** The mark's and its button's opacity: one of the two is drawn at a time. */
async function opacitiesOf(mark: Locator, toggle: Locator): Promise<string[]> {
  return [await styleOf(mark, 'opacity'), await styleOf(toggle, 'opacity')]
}

for (const scheme of ['light', 'dark'] as const) {
  test(`a marca no alto do trilho: aberta, recolhida e na gaveta, no tema ${scheme === 'light' ? 'claro' : 'escuro'}`, async () => {
    const page = await harness.open(PROJECT, { viewport: DESKTOP, replies: owner(), scheme })
    const nav = page.getByRole('navigation', { name: 'Navegação' })
    const mark = nav.getByRole('link', { name: MARK })
    await nav.getByRole('link', { name: 'Construir' }).waitFor()
    const size = await mark.boundingBox()
    assert.deepEqual([size?.width, size?.height], [44, 44], 'the mark is not a 44 px tile')
    const first = nav.locator(
      '[data-slot=sidebar-rail-column] a, [data-slot=sidebar-rail-column] button',
    )
    assert.equal(await first.first().getAttribute('aria-label'), MARK)
    assert.equal(await mark.isVisible(), true)
    await page.keyboard.press('Control+b')
    await atRest(page)
    assert.equal(await mark.isVisible(), true)
    await mark.focus()
    await page.keyboard.press('Enter')
    await page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }).waitFor()
    await page.close()
    const phone = await harness.open(PROJECT, { viewport: PHONE, replies: owner(), scheme })
    await phone.getByRole('button', { name: 'Abrir navegação' }).click()
    const drawer = phone.getByRole('dialog', { name: 'Navegação' })
    await drawer.getByRole('link', { name: MARK }).click()
    await phone.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }).waitFor()
    await phone.close()
  })
}

test('aberta, a marca leva ao Início e o botão de recolher espera ao lado, à vista com o ponteiro perto; recolhida, o botão toma o lugar da marca', async () => {
  const page = await open(PROJECT, DESKTOP, owner())
  const nav = page.getByRole('navigation', { name: 'Navegação' })
  const mark = nav.getByRole('link', { name: MARK })
  const toggle = nav.locator('[data-sidebar=toggle]')
  await nav.getByRole('link', { name: 'Construir' }).waitFor()
  await page.mouse.move(683, 450)
  await atRest(page)
  const box = await mark.boundingBox()
  assert.ok(box, 'the mark is not laid out')
  assert.equal(await page.getByRole('button', { name: /o painel$/ }).count(), 1)
  assert.deepEqual(await opacitiesOf(mark, toggle), ['1', '0'], 'open, the pointer far')
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(centre.x, centre.y)
  await atRest(page)
  assert.deepEqual(await opacitiesOf(mark, toggle), ['1', '1'], 'open, the pointer on the mark')
  const beside = await toggle.boundingBox()
  assert.ok(beside && beside.x >= 72, 'the open button does not sit beside the mark, in the panel')
  assert.equal(await toggle.getAttribute('aria-label'), 'Recolher o painel')
  await page.mouse.move(683, 450)
  await atRest(page)
  await page.keyboard.press('Tab')
  assert.equal(
    await mark.evaluate((one) => one === document.activeElement),
    true,
    'first Tab: mark',
  )
  for (let i = 0; i < 12 && (await toggle.evaluate((one) => one !== document.activeElement)); i++) {
    await page.keyboard.press('Tab')
  }
  await atRest(page)
  assert.deepEqual(await opacitiesOf(mark, toggle), ['1', '1'], 'open, the keyboard on the button')
  await page.keyboard.press('Enter')
  await atRest(page)
  assert.equal((await nav.boundingBox())?.width, 72)
  const place = await toggle.boundingBox()
  assert.deepEqual(place, box, 'collapsed, the button is not in the mark place')
  assert.equal(await toggle.getAttribute('aria-label'), 'Expandir o painel')
  assert.deepEqual(await opacitiesOf(mark, toggle), ['0', '1'], 'collapsed, the focus on it')
  await page.mouse.move(683, 450)
  await atRest(page)
  await page.mouse.move(centre.x, box.y - 8)
  await atRest(page)
  assert.deepEqual(await opacitiesOf(mark, toggle), ['0', '1'], 'collapsed, 8 px above the mark')
  await toggle.click()
  await atRest(page)
  assert.equal((await nav.boundingBox())?.width, 312)
  await page.keyboard.press('Control+b')
  await atRest(page)
  assert.equal((await nav.boundingBox())?.width, 72)
  await page.keyboard.press('Control+b')
  await atRest(page)
  assert.equal((await nav.boundingBox())?.width, 312)
  await page.mouse.move(centre.x, centre.y)
  await mark.click()
  await page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)/ }).waitFor()
  await page.close()
})

test('a barra não tem faixa de recolher', async () => {
  const page = await open(PROJECT, DESKTOP, owner())
  const nav = page.getByRole('navigation', { name: 'Navegação' })
  await nav.getByRole('link', { name: 'Construir' }).waitFor()
  assert.equal(await page.locator('[data-sidebar=rail]').count(), 0)
  assert.equal(await page.getByRole('button', { name: 'Recolher a barra lateral' }).count(), 0)
  await page.close()
})

test('no toque, de 768px, o botão fica visível abaixo da marca', async () => {
  const page = await harness.open(PROJECT, {
    viewport: { width: 800, height: 900 },
    replies: owner(),
    hasTouch: true,
  })
  await touching(page)
  const nav = page.getByRole('navigation', { name: 'Navegação' })
  await nav.getByRole('link', { name: 'Início', exact: true }).waitFor()
  await atRest(page)
  const button = nav.getByRole('button', { name: 'Expandir o painel' })
  assert.equal(await button.isVisible(), true)
  assert.equal(await styleOf(button, 'opacity'), '1')
  const [mark, below] = await Promise.all(
    [nav.getByRole('link', { name: MARK }), button].map((one) => one.boundingBox()),
  )
  assert.ok(mark && below && below.y >= mark.y + mark.height, 'the button is not below the mark')
  await button.tap()
  await atRest(page)
  assert.equal((await nav.boundingBox())?.width, 312)
  const collapse = nav.locator('[data-sidebar=touch-toggle]')
  assert.equal(await collapse.getAttribute('aria-label'), 'Recolher o painel')
  await collapse.tap()
  await atRest(page)
  assert.equal((await nav.boundingBox())?.width, 72)
  await page.close()
  const fine = await open(PROJECT, DESKTOP, owner())
  await fine.getByRole('link', { name: 'Construir' }).waitFor()
  assert.equal(await fine.locator('[data-sidebar=touch-toggle]').isVisible(), false)
  await fine.close()
  const phone = await open(PROJECT, PHONE, owner())
  await phone.getByRole('button', { name: 'Abrir navegação' }).click()
  await phone.getByRole('dialog', { name: 'Navegação' }).getByRole('link', { name: MARK }).waitFor()
  assert.equal(await phone.getByRole('button', { name: /o painel$/ }).count(), 0)
  await phone.close()
})

test('a casca em inglês: o botão da marca diz Collapse the panel', async () => {
  const page = await harness.open(PROJECT, {
    viewport: DESKTOP,
    replies: owner(),
    locale: 'en-US',
  })
  const nav = page.getByRole('navigation', { name: 'Navigation' })
  await nav.getByRole('link', { name: 'Conexus, go to Home' }).waitFor()
  assert.equal(
    await nav.locator('[data-sidebar=toggle]').getAttribute('aria-label'),
    'Collapse the panel',
  )
  await page.close()
})

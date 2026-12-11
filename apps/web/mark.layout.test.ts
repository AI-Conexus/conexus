import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Locator } from 'playwright-core'
import { atRest } from './at-rest.ts'
import { owner } from './frame-replies.ts'
import type { Replies, Viewport } from './layout-harness.ts'
import { createHarness, DESKTOP, PHONE, touching } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { PROJECT_ID } from './sweep-replies.ts'

// The Conexus mark at the top of the rail, the link to Início, and its collapse button: beside it
// while the panel is open, in its place once collapsed (card #2045, criteria 1, 2, 17 and 18), in a
// real browser.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const PROJECT = `/companies/${COMPANY.id}/projects/${PROJECT_ID}`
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

test('com o mouse, o clique na marca leva ao Início; o botão de recolher fica ao lado dela e, recolhido, no lugar dela', async () => {
  const page = await open(PROJECT, DESKTOP, owner())
  const nav = page.getByRole('navigation', { name: 'Navegação' })
  const mark = nav.getByRole('link', { name: MARK })
  const toggle = nav.locator('[data-sidebar=toggle]')
  await nav.getByRole('link', { name: 'Construir' }).waitFor()
  await atRest(page)
  const [box, beside] = await Promise.all([mark.boundingBox(), toggle.boundingBox()])
  assert.ok(box && beside, 'the mark or its button is not laid out')
  assert.ok(beside.x >= box.x + box.width, "the open panel's button is not beside the mark")
  assert.ok(beside.y < box.y + box.height, "the open panel's button is not on the mark's line")
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  await page.mouse.move(centre.x, centre.y)
  await atRest(page)
  assert.equal(await styleOf(mark, 'opacity'), '1', 'open, the pointer on the mark hides it')
  assert.equal(await toggle.getAttribute('aria-label'), 'Recolher o painel')
  await toggle.click()
  await atRest(page)
  assert.equal((await nav.boundingBox())?.width, 72)
  assert.equal(await toggle.getAttribute('aria-label'), 'Expandir o painel')
  await page.mouse.move(centre.x, centre.y)
  await atRest(page)
  assert.deepEqual(
    await opacitiesOf(mark, toggle),
    ['0', '1'],
    'collapsed, the pointer on the mark',
  )
  await page.mouse.move(683, 450)
  await atRest(page)
  assert.deepEqual(
    await opacitiesOf(mark, toggle),
    ['1', '0'],
    'collapsed, the pointer on the sheet',
  )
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
  await page.mouse.click(centre.x, centre.y)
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

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Locator } from 'playwright-core'
import { atRest } from './at-rest.ts'
import { owner } from './frame-replies.ts'
import { createHarness, DESKTOP, PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { DEFAULT_STATES } from './sweep-defaults-states.ts'
import { OWNER, PROJECT_ADDRESS_NAME, projectsPage } from './sweep-replies.ts'

// The frame in a real browser (design V5, V19): the graphite round the sheet, the sheet
// inset in it, and the current place of the sidebar.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

/** Whether the element draws a tick before itself. */
function tickDrawn(element: Element): boolean {
  const tick = getComputedStyle(element, '::before')
  return tick.content !== 'none' && tick.backgroundColor !== 'rgba(0, 0, 0, 0)'
}

/** A computed colour as sRGB channels, whatever notation the browser answers in. */
function channelsOf(locator: Locator, property: 'backgroundColor' | 'color'): Promise<number[]> {
  return locator.evaluate((element, name) => {
    const context = document.createElement('canvas').getContext('2d')
    if (!context) throw new Error('the browser gives no canvas')
    context.fillStyle = getComputedStyle(element)[name]
    context.fillRect(0, 0, 1, 1)
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)]
  }, property)
}

// The frame is the canvas in the light theme, with the current place in `surface-4` and its icon in
// `accent-text`, and graphite in the dark one, as before (design V19).
const GRAPHITE = {
  light: {
    frame: [241, 241, 241],
    sheet: [252, 252, 252],
    current: [230, 230, 230],
    text2: [88, 88, 88],
    icon: [138, 96, 6],
  },
  dark: {
    frame: [16, 16, 16],
    sheet: [25, 25, 25],
    current: [43, 43, 43],
    text2: [177, 177, 177],
    icon: [255, 215, 102],
  },
}

for (const scheme of ['light', 'dark'] as const) {
  test(`a folha encaixada na moldura, no tema ${scheme}`, async () => {
    const page = await harness.open(`/${COMPANY.nickname}/projects/${PROJECT_ADDRESS_NAME}`, {
      viewport: DESKTOP,
      replies: owner(),
      scheme,
    })
    const nav = page.getByRole('navigation', { name: 'Navegação' })
    const label = nav.getByText('O app', { exact: true })
    await label.waitFor()
    await atRest(page)
    const frame = page.locator('[data-slot=sidebar-wrapper]')
    const sheet = page.locator('[data-slot=sidebar-inset]')
    assert.deepEqual(await channelsOf(frame, 'backgroundColor'), GRAPHITE[scheme].frame)
    assert.deepEqual(await channelsOf(sheet, 'backgroundColor'), GRAPHITE[scheme].sheet)
    assert.equal(
      await nav.evaluate((element) => getComputedStyle(element).backgroundColor),
      'rgba(0, 0, 0, 0)',
      'the sidebar paints a ground of its own over the frame',
    )
    assert.deepEqual(await channelsOf(label, 'color'), GRAPHITE[scheme].text2)
    const [around, inset, bar] = await Promise.all([
      frame.boundingBox(),
      sheet.boundingBox(),
      nav.boundingBox(),
    ])
    assert.ok(around && inset && bar, 'the frame is not laid out')
    assert.deepEqual(
      {
        left: inset.x - (bar.x + bar.width),
        top: inset.y - around.y,
        right: around.x + around.width - (inset.x + inset.width),
        bottom: around.y + around.height - (inset.y + inset.height),
        corner: await sheet.evaluate((element) => getComputedStyle(element).borderRadius),
      },
      { left: 0, top: 8, right: 8, bottom: 8, corner: '16px' },
    )
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

test('a folha encaixada na moldura: a 768 px tem a margem e o canto, a 390 px ocupa a tela sem rolagem lateral', async () => {
  const tablet = await harness.open(`/${COMPANY.nickname}`, {
    viewport: { width: 768, height: 900 },
    replies: owner(),
  })
  const inset = tablet.locator('[data-slot=sidebar-inset]')
  await tablet.getByRole('navigation', { name: 'Navegação' }).waitFor()
  await atRest(tablet)
  const box = await inset.boundingBox()
  assert.deepEqual(
    [box?.y, 768 - ((box?.x ?? 0) + (box?.width ?? 0))],
    [8, 8],
    'at 768px the sheet is not inset',
  )
  assert.equal(await inset.evaluate((element) => getComputedStyle(element).borderRadius), '16px')
  await tablet.close()

  const phone = await harness.open(`/${COMPANY.nickname}`, {
    viewport: PHONE,
    replies: owner(),
  })
  const sheet = phone.locator('[data-slot=sidebar-inset]')
  await phone.getByRole('button', { name: /Abrir navegação/ }).waitFor()
  await atRest(phone)
  const whole = await sheet.boundingBox()
  assert.deepEqual([whole?.x, whole?.y, whole?.width], [0, 0, PHONE.width])
  assert.equal(await sheet.evaluate((element) => getComputedStyle(element).borderRadius), '0px')
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), PHONE.width)
  await phone.getByRole('button', { name: /Abrir navegação/ }).click()
  const drawer = phone.locator('[data-slot=sheet-content]')
  await drawer.waitFor()
  assert.deepEqual(await channelsOf(drawer, 'backgroundColor'), GRAPHITE.light.frame)
  await phone.close()
})

for (const scheme of ['light', 'dark'] as const) {
  test(`o lugar atual do trilho: a marca desliza sob ele e o ícone acende, no tema ${scheme}`, async () => {
    const page = await harness.open(`/${COMPANY.nickname}`, {
      viewport: DESKTOP,
      replies: owner(),
      scheme,
    })
    const nav = page.getByRole('navigation', { name: 'Navegação' })
    const home = nav.getByRole('link', { name: 'Início', exact: true })
    const other = nav.getByRole('link', { name: 'Apps' })
    const marker = nav.locator('[data-slot=sidebar-marker]')
    await home.waitFor()
    await atRest(page)
    assert.equal(await home.getAttribute('aria-current'), 'page')
    assert.deepEqual(await channelsOf(marker, 'backgroundColor'), GRAPHITE[scheme].current)
    assert.deepEqual(
      await marker.boundingBox(),
      await home.locator('[data-slot=rail-icon]').boundingBox(),
    )
    assert.equal(
      await home
        .locator('[data-slot=rail-icon]')
        .evaluate((element) => getComputedStyle(element).backgroundColor),
      'rgba(0, 0, 0, 0)',
      'the current place paints a fill of its own over the marker',
    )
    assert.deepEqual(await channelsOf(home.locator('svg'), 'color'), GRAPHITE[scheme].icon)
    assert.equal(await home.evaluate(tickDrawn), false, 'the current place draws a tick')
    assert.equal(await other.getAttribute('aria-current'), null)
    assert.deepEqual(await channelsOf(other.locator('svg'), 'color'), GRAPHITE[scheme].text2)
    assert.equal(
      await other.evaluate((element) => getComputedStyle(element).backgroundColor),
      'rgba(0, 0, 0, 0)',
    )
    await page.close()
  })
}

// A place in a list with an icon, such as a section of Configurações, in the panel beside the rail
// where Configurações is the current section.
test('em Configurações a seção aberta acende o ícone no painel, e Integrações não é o lugar atual', async () => {
  const state = DEFAULT_STATES.find((one) => one.name.endsWith('padrões da empresa do dono'))
  assert.ok(state, 'the sweep lacks the owner at Padrões da empresa')
  const page = await harness.open(state.path, { viewport: DESKTOP, replies: state.replies })
  await state.settle(page)
  await atRest(page)
  const bar = page.locator('[data-sidebar=sidebar]')
  const current = bar.locator('a[aria-current=page]')
  assert.equal(await current.count(), 1, 'the panel marks more than one current place')
  assert.deepEqual(await channelsOf(current, 'backgroundColor'), GRAPHITE.light.current)
  assert.deepEqual(await channelsOf(current.locator('svg'), 'color'), GRAPHITE.light.icon)
  const other = bar.getByRole('link', { name: 'Integrações' })
  assert.equal(await other.getAttribute('aria-current'), null)
  assert.deepEqual(await channelsOf(other.locator('svg'), 'color'), GRAPHITE.light.text2)
  const rail = page.getByRole('navigation', { name: 'Navegação' })
  const ajustes = rail.getByRole('link', { name: 'Configurações' })
  assert.equal(await ajustes.getAttribute('aria-current'), 'page')
  await page.close()
})

test('no celular, com a versão publicada na Prévia, o alto do Construir não desenha uma faixa vazia', async () => {
  const page = await harness.open(`/${COMPANY.nickname}/projects/${PROJECT_ADDRESS_NAME}`, {
    viewport: PHONE,
    replies: { ...OWNER, ...projectsPage(COMPANY.id, { appVersion: 2, publishedVersion: 2 }) },
  })
  // The version stays for a screen reader; its line has nothing else to show.
  const line = page.getByText('Versão 2 · publicada').locator('..')
  // A line of no height is not visible to Playwright, so wait for it in the page.
  await line.waitFor({ state: 'attached' })
  await page.getByTitle('Prévia').waitFor()
  await atRest(page)
  assert.equal((await line.boundingBox())?.height, 0)
  await page.close()
})

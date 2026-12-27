import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { Locator, Page } from 'playwright-core'
import { atRest } from './at-rest.ts'
import { owner } from './frame-replies.ts'
import { createHarness, DESKTOP, PHONE } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { DEFAULT_STATES } from './sweep-defaults-states.ts'
import { OWNER, PROJECT_ADDRESS_NAME, projectsPage } from './sweep-replies.ts'

// The frame in a real browser (design V5, V19): the graphite of the sidebar, the sheet flush
// against it behind one hairline, and the current place of the sidebar.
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

type Edges = { left: number; top: number; right: number; bottom: number }

/** How the sheet stands in the frame, against the column at its left, and the two left lines. */
async function frameOf(page: Page, edge: 'navigation' | 'rail') {
  const nav = page.getByRole('navigation', { name: 'Navegação' })
  const rail = nav.locator('[data-slot=sidebar-rail-column]')
  const sheet = page.locator('[data-slot=sidebar-inset]')
  const [around, inset, column] = await Promise.all([
    page.locator('[data-slot=sidebar-wrapper]').boundingBox(),
    sheet.boundingBox(),
    (edge === 'rail' ? rail : nav).boundingBox(),
  ])
  assert.ok(around && inset && column, 'the frame is not laid out')
  const gaps: Edges = {
    left: inset.x - (column.x + column.width),
    top: inset.y - around.y,
    right: around.x + around.width - (inset.x + inset.width),
    bottom: around.y + around.height - (inset.y + inset.height),
  }
  return {
    gaps,
    ...(await sheet.evaluate((element) => {
      const style = getComputedStyle(element)
      return { corner: style.borderRadius, shadow: style.boxShadow, line: style.borderLeftWidth }
    })),
    railLine: await rail.evaluate((element) => getComputedStyle(element).borderRightColor),
    icon: await rail
      .locator('[data-slot=rail-icon]')
      .first()
      .evaluate((element) => element.getBoundingClientRect().x),
    sideways: await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  }
}

const FLUSH = {
  gaps: { left: 0, top: 0, right: 0, bottom: 0 },
  corner: '0px',
  shadow: 'none',
  line: '1px',
}

const NO_LINE = 'rgba(0, 0, 0, 0)'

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
// `current` is the soft ipê of `place`, which marks where the person is (design V5); the rest is graphite.
const GRAPHITE = {
  light: {
    frame: [241, 241, 241],
    sheet: [252, 252, 252],
    current: [248, 232, 189],
    text2: [88, 88, 88],
    icon: [138, 96, 6],
  },
  dark: {
    frame: [16, 16, 16],
    sheet: [25, 25, 25],
    current: [43, 42, 28],
    text2: [177, 177, 177],
    icon: [255, 215, 102],
  },
}

for (const scheme of ['light', 'dark'] as const) {
  test(`a folha encostada na moldura, no tema ${scheme}`, async () => {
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
    const { railLine, icon, sideways, ...drawn } = await frameOf(page, 'navigation')
    assert.deepEqual(drawn, FLUSH)
    assert.notEqual(railLine, NO_LINE, 'no line between the rail and the panel')
    assert.equal(sideways, 0)
    assert.deepEqual(page.problems, [])
    await page.close()
  })
}

test('o trilho sozinho desenha um só fio, e os seus ícones não andam: sem painel, com o painel e com ele recolhido', async () => {
  const home = await harness.open(`/${COMPANY.nickname}`, { viewport: DESKTOP, replies: owner() })
  await home.getByRole('navigation', { name: 'Navegação' }).waitFor()
  await atRest(home)
  const alone = await frameOf(home, 'rail')
  await home.close()

  const page = await harness.open(`/${COMPANY.nickname}/projects/${PROJECT_ADDRESS_NAME}`, {
    viewport: DESKTOP,
    replies: owner(),
  })
  await page
    .getByRole('navigation', { name: 'Navegação' })
    .getByText('O app', { exact: true })
    .waitFor()
  await atRest(page)
  const open = await frameOf(page, 'navigation')
  await page.keyboard.press('Control+b')
  await page.getByRole('button', { name: 'Expandir o painel' }).waitFor({ state: 'attached' })
  await atRest(page)
  const collapsed = await frameOf(page, 'rail')
  await page.close()

  for (const { railLine, icon, sideways, ...drawn } of [alone, collapsed]) {
    assert.deepEqual(drawn, FLUSH)
    assert.equal(railLine, NO_LINE, 'the rail draws a second line beside the sheet')
    assert.equal(sideways, 0)
  }
  assert.deepEqual([alone.icon, collapsed.icon], [open.icon, open.icon])
})

test('a 768 px a folha encosta no trilho e nas bordas, a 390 px ocupa a tela sem rolagem lateral', async () => {
  const tablet = await harness.open(`/${COMPANY.nickname}`, {
    viewport: { width: 768, height: 900 },
    replies: owner(),
  })
  await tablet.getByRole('navigation', { name: 'Navegação' }).waitFor()
  await atRest(tablet)
  const { railLine, icon, sideways, ...drawn } = await frameOf(tablet, 'rail')
  assert.deepEqual(drawn, FLUSH)
  assert.equal(sideways, 0)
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
  assert.equal(await sheet.evaluate((element) => getComputedStyle(element).borderLeftWidth), '0px')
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
  const ajustes = rail.getByRole('link', { name: 'Ajustes' })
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

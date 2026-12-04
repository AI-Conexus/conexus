// Defect: a page of the built site shows a diagram as nothing, "Expand" does not open it at the size
// it was drawn, the site speaks anything but English, a text link wears ipê at rest, the text and its contents list leave the sheet's
// centre, or a sidebar row leaves DESIGN.md's list-row. It opens what `npm run build` wrote in
// Chromium.
import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { after, before, test } from 'node:test'
import { load } from 'js-yaml'
import { chromium } from 'playwright-core'

const BUILD = join(import.meta.dirname, 'build')
const ORIGIN = 'http://site.test'
const LAKEHOUSE = '/knowledge/lakehouse/overview/'
let browser

before(async () => {
  browser = await chromium.launch()
})
after(() => browser?.close())

async function open(path, colorScheme = 'light', width = 1280) {
  const page = await browser.newPage({ colorScheme, viewport: { width, height: 800 } })
  await page.route(`${ORIGIN}/**`, (route) => {
    const file = join(BUILD, new URL(route.request().url()).pathname)
    const served =
      existsSync(file) && statSync(file).isDirectory() ? join(file, 'index.html') : file
    return existsSync(served) ? route.fulfill({ path: served }) : route.fulfill({ status: 404 })
  })
  await page.goto(`${ORIGIN}${path}`)
  return page
}

for (const [name, path] of [
  ['do Lakehouse', LAKEHOUSE],
  ['da entrada', '/'],
]) {
  test(`o tema desenha o diagrama ${name} na página`, async () => {
    const page = await open(path)
    await page.locator('.diagram > .docusaurus-mermaid-container > svg').first().waitFor()
    await page.close()
  })
}

for (const width of [1280, 390]) {
  test(`Expand abre o diagrama no tamanho do viewBox e Close o tira da página em ${width}`, async () => {
    const page = await open(LAKEHOUSE, 'light', width)
    const figure = page.locator('.diagram').first()
    const drawn = figure.locator(':scope > .docusaurus-mermaid-container > svg')
    await drawn.waitFor()
    const size = await drawn.evaluate((svg) => ({
      width: Math.round(svg.viewBox.baseVal.width),
      height: Math.round(svg.viewBox.baseVal.height),
    }))
    await figure.getByRole('button', { name: 'Expand' }).click()
    const dialog = page.getByRole('dialog', { name: 'Expanded diagram' })
    const copy = await dialog.locator('svg').first().boundingBox()
    assert.deepEqual({ width: Math.round(copy.width), height: Math.round(copy.height) }, size)
    if (width === 1280) await dialog.getByRole('button', { name: 'Close' }).click()
    else await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Expand')
    // The dialog is hidden before its `close` event, which removes the copy, runs.
    await page.locator('.diagram-dialog [id]').first().waitFor({ state: 'detached' })
    await page.close()
  })
}

test('the site speaks English', async () => {
  const page = await open(LAKEHOUSE, 'light', 1366)
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en')
  assert.equal(await page.locator('.navbar__search-input').getAttribute('placeholder'), 'Search')
  await page.locator('.diagram').first().getByRole('button', { name: 'Expand' }).waitFor()
  assert.equal(
    await page
      .locator('.theme-doc-toc-desktop')
      .evaluate((toc) => getComputedStyle(toc, '::before').content),
    '"On this page"',
  )
  await page.close()
})

// Every doc page at 1366, and the page with a contents list at the widths where another rule sizes it.
const DOC_PAGES = globSync('**/index.html', { cwd: BUILD })
  .filter((file) => readFileSync(join(BUILD, file), 'utf8').includes('theme-doc-markdown'))
  .map((file) => `/${dirname(file)}/`.replace('/./', '/'))
const CENTRED = [...DOC_PAGES.map((path) => [path, 1366]), [LAKEHOUSE, 996], [LAKEHOUSE, 1920]]

for (const [path, width] of CENTRED) {
  test(`o texto e "On this page" ficam no centro da folha em ${path} a ${width}`, async () => {
    const page = await open(path, 'light', width)
    const { left, right } = await page.evaluate(() => {
      function box(selector) {
        return document.querySelector(selector)?.getBoundingClientRect()
      }
      const sheet = box('.main-wrapper main')
      const article = box('main article')
      const toc = box('.theme-doc-toc-desktop')
      const block = toc?.width ? toc : article
      return { left: article.left - sheet.left, right: sheet.right - block.right }
    })
    assert.ok(Math.abs(left - right) <= 1, `${left} px on the left, ${right} px on the right`)
    await page.close()
  })
}

for (const scheme of ['light', 'dark']) {
  test(`o link de texto sublinha na cor do texto no tema ${scheme}`, async () => {
    const page = await open(LAKEHOUSE, scheme)
    const link = page.locator('.theme-doc-markdown p a:not(.hash-link)').first()
    const { color, line } = await link.evaluate((one) => {
      const style = getComputedStyle(one)
      return { color: style.color, line: style.textDecorationColor }
    })
    assert.equal(line, color)
    await page.close()
  })
}

test('as quatro abas', async () => {
  const page = await open(LAKEHOUSE, 'light', 1366)
  assert.deepEqual(
    await page.locator('.navbar__items:not(.navbar__items--right) .navbar__link').allTextContents(),
    ['Docs', 'Reference', 'Decisions and rules', 'Product'],
  )
  await page.close()
})

/** The names of the sidebar's own rows, without the rows inside them. */
function rows(page) {
  return page
    .locator(
      '.theme-doc-sidebar-menu > li > .menu__link, .theme-doc-sidebar-menu > li > .menu__list-item-collapsible > .menu__link',
    )
    .allTextContents()
}

test('the sidebar sections are English', async () => {
  const order = [
    ['Start', 'start'],
    ['Access', 'access'],
    ['Connectors', 'connectors'],
    ['Lakehouse', 'lakehouse'],
    ['Agents and Mastra', 'agents'],
    ['Apps and the Builder', 'apps'],
    ['Platform', 'platform'],
    ['Memory and Ontology', 'memory'],
  ]
  const withPages = order.filter(
    ([, folder]) => globSync(`../knowledge/${folder}/*.md`, { cwd: import.meta.dirname }).length,
  )
  const page = await open(LAKEHOUSE, 'light', 1366)
  assert.deepEqual(await rows(page), [...withPages.map(([label]) => label), 'How-to'])
  for (const [label, folder] of [
    ['Apps and the Builder', 'apps'],
    ['Lakehouse', 'lakehouse'],
  ]) {
    await page.locator('.theme-doc-sidebar-menu').getByRole('link', { name: label }).click()
    await page.waitForURL(`${ORIGIN}/knowledge/${folder}/overview/`)
  }
  await page.close()
})

test('decisões por módulo', async () => {
  const page = await open('/docs/decisions/access/better-auth-for-passwords/', 'light', 1366)
  const modules = page.locator(
    '.theme-doc-sidebar-item-category-level-2 .theme-doc-sidebar-item-category',
  )
  assert.deepEqual(
    await modules.locator(':scope > .menu__list-item-collapsible > .menu__link').allTextContents(),
    [
      'Access',
      'Connectors',
      'Lakehouse',
      'Agents and Mastra',
      'Apps and the Builder',
      'Platform',
      'Memory and Ontology',
    ],
  )
  await page.close()
})

test('Reference lists stack, boundaries, screens and packages', async () => {
  const page = await open('/docs/reference/packages/', 'light', 1366)
  const links = page.locator('.theme-doc-sidebar-menu a[href]')
  assert.deepEqual(await links.allTextContents(), ['Stack', 'Boundaries', 'Screens', 'Packages'])
  assert.deepEqual(await links.evaluateAll((all) => all.map((link) => link.getAttribute('href'))), [
    '/docs/reference/stack/',
    '/docs/reference/boundaries/',
    '/docs/reference/screens/',
    '/docs/reference/packages/',
  ])
  assert.ok(!existsSync(join(BUILD, 'docs/reference/impeccable.md')), 'impeccable.md is served')
  await page.close()
})

test('Produto só com o aprovado', async () => {
  const page = await open('/VISION/', 'light', 1366)
  const links = await page
    .locator('.theme-doc-sidebar-menu a[href]')
    .evaluateAll((all) => all.map((link) => link.getAttribute('href')))
  assert.deepEqual(links, [
    '/VISION/',
    '/docs/product/conceito/',
    '/docs/product/mapa/',
    '/docs/product/catalogo/',
    '/docs/product/movimento/',
  ])
  for (const proposed of ['jornadas', 'telas']) {
    assert.ok(!existsSync(join(BUILD, 'docs/product', proposed)), `${proposed} is in the build`)
    assert.ok(!existsSync(join(BUILD, `docs/product/${proposed}.md`)), `${proposed}.md is served`)
  }
  await page.close()
})

test('a linha da barra lateral é a list-row do DESIGN.md', async () => {
  const design = load(
    /^---\n([\s\S]*?)\n---/.exec(readFileSync(new URL('../DESIGN.md', import.meta.url), 'utf8'))[1],
  )
  const { padding, height } = design.components['list-row']
  const page = await open(LAKEHOUSE, 'light', 1366)
  const row = await page
    .locator('.theme-doc-sidebar-menu [aria-current="page"]')
    .evaluate((link) => {
      const style = getComputedStyle(link)
      return [style.paddingTop, style.paddingLeft, `${link.offsetHeight}px`].map(parseFloat)
    })
  const rowHeight = design.spacing[height.match(/spacing\.(\w+)/)[1]]
  assert.deepEqual(row, [...padding.split(' '), rowHeight].map(parseFloat))
  await page.close()
})

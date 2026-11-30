// Defect: a page of the built site shows a diagram as nothing, "Ampliar" does not open it at the size
// it was drawn, a text link wears ipê at rest, the text and its contents list leave the sheet's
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

test('o tema desenha o diagrama do Lakehouse na página', async () => {
  const page = await open(LAKEHOUSE)
  await page.locator('.diagram > .docusaurus-mermaid-container > svg').first().waitFor()
  await page.close()
})

for (const width of [1280, 390]) {
  test(`Ampliar abre o diagrama no tamanho do viewBox e Fechar o tira da página em ${width}`, async () => {
    const page = await open(LAKEHOUSE, 'light', width)
    const figure = page.locator('.diagram').first()
    const drawn = figure.locator(':scope > .docusaurus-mermaid-container > svg')
    await drawn.waitFor()
    const size = await drawn.evaluate((svg) => ({
      width: Math.round(svg.viewBox.baseVal.width),
      height: Math.round(svg.viewBox.baseVal.height),
    }))
    await figure.getByRole('button', { name: 'Ampliar' }).click()
    const dialog = page.getByRole('dialog', { name: 'Diagrama ampliado' })
    const copy = await dialog.locator('svg').first().boundingBox()
    assert.deepEqual({ width: Math.round(copy.width), height: Math.round(copy.height) }, size)
    if (width === 1280) await dialog.getByRole('button', { name: 'Fechar' }).click()
    else await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Ampliar')
    // The dialog is hidden before its `close` event, which removes the copy, runs.
    await page.locator('.diagram-dialog [id]').first().waitFor({ state: 'detached' })
    await page.close()
  })
}

// Every doc page at 1366, and the page with a contents list at the widths where another rule sizes it.
const DOC_PAGES = globSync('**/index.html', { cwd: BUILD })
  .filter((file) => readFileSync(join(BUILD, file), 'utf8').includes('theme-doc-markdown'))
  .map((file) => `/${dirname(file)}/`.replace('/./', '/'))
const CENTRED = [...DOC_PAGES.map((path) => [path, 1366]), [LAKEHOUSE, 996], [LAKEHOUSE, 1920]]

for (const [path, width] of CENTRED) {
  test(`o texto e "Nesta página" ficam no centro da folha em ${path} a ${width}`, async () => {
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

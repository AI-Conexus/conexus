// Defect: the entry is not Start here or a word of it does not open its glossary entry, a page of the
// built site shows a diagram as nothing, "Expand" does not open it at the size it was drawn, the site
// speaks anything but English, a tab does not open its overview, a how-to is in neither Develop nor
// Operate, a page does not say when it changed, a text link wears ipê at rest, the text and its
// contents list leave the sheet's centre, or a sidebar row leaves DESIGN.md's list-row.
// It opens what `npm run build` wrote in Chromium.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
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
  ['Lakehouse', LAKEHOUSE],
  ['Conexus from the inside', '/knowledge/start/'],
]) {
  test(`the theme draws the ${name} diagram on the page`, async () => {
    const page = await open(path)
    await page.locator('.diagram > .docusaurus-mermaid-container > svg').first().waitFor()
    await page.close()
  })
}

for (const width of [1280, 390]) {
  test(`Expand opens the diagram at its viewBox size and Close removes it at ${width}`, async () => {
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
  test(`the text and "On this page" are centred in the sheet at ${path} at ${width}`, async () => {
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
  test(`a text link is underlined in the text colour in the ${scheme} theme`, async () => {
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

const NAVBAR = '.navbar__items:not(.navbar__items--right) .navbar__link'
const MODULES = [
  ['Access', 'access'],
  ['Connectors', 'connectors'],
  ['Lakehouse', 'lakehouse'],
  ['Agents and Mastra', 'agents'],
  ['Apps and the Builder', 'apps'],
  ['Platform', 'platform'],
  ['Memory and Ontology', 'memory'],
]
const PRODUCT = [
  '/VISION/',
  '/docs/product/conceito/',
  '/docs/product/mapa/',
  '/docs/product/catalogo/',
  '/docs/product/movimento/',
]
const PARTS = MODULES.filter(
  ([, folder]) => globSync(`../knowledge/${folder}/*.md`, { cwd: import.meta.dirname }).length,
).map(([label]) => label)

test('the five tabs', async () => {
  const page = await open(LAKEHOUSE, 'light', 1366)
  assert.deepEqual(await page.locator(NAVBAR).allTextContents(), [
    'Start',
    'Understand',
    'Do',
    'Look up',
    'Product',
  ])
  await page.close()
})

test('the entry is Start here', async () => {
  const page = await open('/', 'light', 1366)
  assert.equal(await page.locator('h1').textContent(), 'Start here')
  assert.equal(
    await page.locator('article ol > li').nth(2).locator('a').getAttribute('href'),
    '/docs/tutorials/first-change/',
  )
  for (const href of ['/docs/glossary/', '/docs/tutorials/first-change/']) {
    assert.ok(await page.locator(`article a[href="${href}"]`).count(), `no link to ${href}`)
  }
  assert.deepEqual(await page.locator(NAVBAR).allTextContents(), [
    'Start',
    'Understand',
    'Do',
    'Look up',
    'Product',
  ])
  await page.close()
})

test('each entry word opens its glossary entry', async () => {
  const page = await open('/', 'light', 1366)
  const words = page
    .locator('h2', { hasText: 'Words you will meet' })
    .locator('xpath=following-sibling::ul[1]')
    .locator('a')
  const hrefs = await words.evaluateAll((all) => all.map((link) => link.getAttribute('href')))
  assert.ok(hrefs.length > 0, 'no words')
  for (const href of hrefs) assert.match(href, /^\/docs\/glossary\/#[a-z0-9-]+$/)
  await words.filter({ hasText: /^Hub$/ }).click()
  await page.waitForURL(`${ORIGIN}/docs/glossary/#hub`)
  const hub = page.locator('article h2#hub')
  await hub.waitFor()
  assert.equal(await hub.evaluate((heading) => heading.firstChild.textContent), 'Hub')
  assert.ok(await hub.evaluate((heading) => heading.getBoundingClientRect().top < 200))
  await page.close()
})

/** The cards of an overview: each one's title and sentence. */
function cards(page) {
  return page.locator('article a.card').evaluateAll((all) =>
    all.map((card) => ({
      title: card.querySelector('.theme-doc-card-title')?.textContent,
      sentence: card.querySelector('p')?.textContent ?? '',
      href: card.getAttribute('href'),
    })),
  )
}

test('each tab opens its overview', async () => {
  const page = await open(LAKEHOUSE, 'light', 1366)
  for (const [tab, path, key, expected] of [
    ['Understand', '/understand/', 'title', [...PARTS, 'Architecture', 'Decisions']],
    ['Do', '/do/', 'title', ['Develop', 'Operate']],
    ['Look up', '/look-up/', 'title', ['Reference', 'Rules']],
    ['Product', '/product/', 'href', PRODUCT],
  ]) {
    await page.locator(NAVBAR, { hasText: tab }).click()
    await page.waitForURL(`${ORIGIN}${path}`)
    // The address changes before the page is drawn.
    await page.getByRole('heading', { level: 1, name: tab }).waitFor()
    const found = await cards(page)
    assert.deepEqual(
      found.map((card) => card[key]),
      expected,
      tab,
    )
    for (const { title, sentence } of found) {
      assert.doesNotMatch(sentence, /^(\d+ items?)?$/, `${tab}: ${title} has no sentence`)
    }
  }
  await page.locator(NAVBAR, { hasText: 'Understand' }).click()
  await page.locator('article a.card', { hasText: 'Connectors' }).click()
  await page.waitForURL(`${ORIGIN}/knowledge/connectors/overview/`)
  await page.close()
})

for (const [width, columns] of [
  [1366, 2],
  [390, 1],
]) {
  test(`an overview shows whole titles and sentences in ${columns} columns at ${width}`, async () => {
    const page = await open('/do/operate/', 'light', width)
    const all = await page.locator('article a.card').evaluateAll((found) =>
      found.map((card) => {
        const texts = [...card.querySelectorAll('.theme-doc-card-title, p')]
        return {
          left: Math.round(card.getBoundingClientRect().left),
          cut: texts.some((text) => text.scrollWidth > text.clientWidth),
        }
      }),
    )
    assert.equal(new Set(all.map(({ left }) => left)).size, columns)
    assert.ok(
      all.every(({ cut }) => !cut),
      'a card cuts its text',
    )
    await page.close()
  })
}

test('every how-to sits in Develop or Operate', async () => {
  const page = await open('/do/develop/', 'light', 1366)
  const develop = (await cards(page)).map(({ href }) => href)
  await page.goto(`${ORIGIN}/do/operate/`)
  const operate = (await cards(page)).map(({ href }) => href)
  assert.deepEqual(develop, [
    '/docs/how-to/add-a-subject/',
    '/docs/how-to/local-database/',
    '/docs/how-to/app-authoring-in-claude-code/',
  ])
  assert.deepEqual(
    [...develop, ...operate].sort(),
    globSync('docs/how-to/*.md', { cwd: join(import.meta.dirname, '..') })
      .map((file) => `/${file.replace(/\.md$/, '/')}`)
      .sort(),
  )
  await page.close()
})

test('a page shows its last update', async () => {
  const file = 'knowledge/lakehouse/overview.md'
  const seconds = execFileSync('git', ['log', '-1', '--format=%ct', '--', file], {
    cwd: join(import.meta.dirname, '..'),
    encoding: 'utf8',
  })
  // Docusaurus writes the instant in UTC.
  const committed = new Date(Number(seconds) * 1000).toISOString().slice(0, 10)
  const page = await open(LAKEHOUSE, 'light', 1366)
  const updated = page.locator('.theme-last-updated')
  assert.match(await updated.textContent(), /Last updated\s+on/)
  assert.equal((await updated.locator('time').getAttribute('datetime')).slice(0, 10), committed)
  await page.close()
})

/** The names of the rows inside a tab's sector, without the rows inside them. */
function rows(page) {
  const row = '.theme-doc-sidebar-item-category-level-1 > .menu__list > li'
  return page
    .locator(`${row} > .menu__link, ${row} > .menu__list-item-collapsible > .menu__link`)
    .allTextContents()
}

test('the sidebar sections are English', async () => {
  const page = await open(LAKEHOUSE, 'light', 1366)
  assert.deepEqual(await rows(page), [...PARTS, 'Architecture', 'Decisions'])
  for (const [label, folder] of [
    ['Apps and the Builder', 'apps'],
    ['Lakehouse', 'lakehouse'],
  ]) {
    await page.locator('.theme-doc-sidebar-menu').getByRole('link', { name: label }).click()
    await page.waitForURL(`${ORIGIN}/knowledge/${folder}/overview/`)
  }
  await page.goto(`${ORIGIN}/knowledge/start/run/`)
  assert.deepEqual(await rows(page), [
    'Start here',
    'Glossary',
    'Make your first change',
    'Conexus from the inside',
    'How to run it',
    'The stack',
  ])
  await page.close()
})

test('decisions by module', async () => {
  const page = await open('/docs/decisions/access/better-auth-for-passwords/', 'light', 1366)
  assert.deepEqual(
    await page
      .locator(
        '.theme-doc-sidebar-item-category-level-3 > .menu__list-item-collapsible > .menu__link',
      )
      .allTextContents(),
    MODULES.map(([label]) => label),
  )
  await page.close()
})

test('Reference lists stack, boundaries, screens and packages', async () => {
  const page = await open('/docs/reference/packages/', 'light', 1366)
  const links = page.locator('.theme-doc-sidebar-item-category-level-2 .menu__list a[href]')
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

test('Product shows only what is approved', async () => {
  const page = await open('/VISION/', 'light', 1366)
  const links = await page
    .locator('.theme-doc-sidebar-menu a[href]')
    .evaluateAll((all) => all.map((link) => link.getAttribute('href')))
  assert.deepEqual(links, ['/product/', ...PRODUCT])
  for (const proposed of ['jornadas', 'telas']) {
    assert.ok(!existsSync(join(BUILD, 'docs/product', proposed)), `${proposed} is in the build`)
    assert.ok(!existsSync(join(BUILD, `docs/product/${proposed}.md`)), `${proposed}.md is served`)
  }
  await page.close()
})

test('a sidebar row is the list-row of DESIGN.md', async () => {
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

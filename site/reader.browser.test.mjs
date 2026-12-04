// Defect: the entry is not Start here, a word of it does not open its glossary entry, or the Product
// tab shows more than the vision. It opens what `npm run build` wrote in Chromium.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { BUILD, cards, NAVBAR, ORIGIN, open } from './browser.mjs'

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

test('Product is the vision', async () => {
  const page = await open('/product/', 'light', 1366)
  assert.deepEqual(
    (await cards(page)).map(({ title, href }) => ({ title, href })),
    [{ title: 'Vision', href: '/VISION/' }],
  )
  await page.goto(`${ORIGIN}/VISION/`)
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'en')
  assert.equal(await page.locator('h1').textContent(), 'Vision')
  const links = await page
    .locator('.theme-doc-sidebar-menu a[href]')
    .evaluateAll((all) => all.map((link) => link.getAttribute('href')))
  assert.deepEqual(links, ['/product/', '/VISION/'])
  for (const proposed of ['jornadas', 'telas']) {
    assert.ok(!existsSync(join(BUILD, 'docs/product', proposed)), `${proposed} is in the build`)
    assert.ok(!existsSync(join(BUILD, `docs/product/${proposed}.md`)), `${proposed}.md is served`)
  }
  await page.close()
})

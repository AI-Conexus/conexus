// Defect: the entry is not Start here, a word of it does not open its glossary section, or the Product
// tab shows more than the vision. It opens what `npm run build` wrote in Chromium.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cards, NAVBAR, ORIGIN, open } from './browser.mjs'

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

test('each entry word opens the glossary section that covers it', async () => {
  const page = await open('/', 'light', 1366)
  const words = await page
    .locator('h2', { hasText: 'Words you will meet' })
    .locator('xpath=following-sibling::ul[1]')
    .locator('a')
    .evaluateAll((all) => all.map((link) => [link.textContent, link.getAttribute('href')]))
  assert.ok(words.length > 0, 'no words')
  for (const [word, href] of words) {
    assert.match(href, /^\/docs\/glossary\/#[a-z0-9-]+$/)
    await page.goto(`${ORIGIN}${href}`)
    const section = await page.locator(`article h2#${href.split('#')[1]}`).evaluate((heading) => {
      let text = ''
      for (let node = heading.nextElementSibling; node && node.tagName !== 'H2'; ) {
        text += node.textContent
        node = node.nextElementSibling
      }
      return text
    })
    assert.ok(section.toLowerCase().includes(word.toLowerCase()), `${href} does not cover ${word}`)
  }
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
  await page.close()
})

// The built site in Chromium, shared by the browser test files: one browser for the file that imports
// it, and each page served from what `npm run build` wrote.
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { after, before } from 'node:test'
import { chromium } from 'playwright-core'

export const BUILD = join(import.meta.dirname, 'build')
export const ORIGIN = 'http://site.test'
/** The tabs of the navbar, without the search. */
export const NAVBAR = '.navbar__items:not(.navbar__items--right) .navbar__link'
let browser

before(async () => {
  browser = await chromium.launch()
})
after(() => browser?.close())

export async function open(path, colorScheme = 'light', width = 1280) {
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

/** The cards of an overview: each one's title and sentence. */
export function cards(page) {
  return page.locator('article a.card').evaluateAll((all) =>
    all.map((card) => ({
      title: card.querySelector('.theme-doc-card-title')?.textContent,
      sentence: card.querySelector('p')?.textContent ?? '',
      href: card.getAttribute('href'),
    })),
  )
}

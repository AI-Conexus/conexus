import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { Page } from 'playwright-core'
import type { Viewport } from './layout-harness.ts'
import { createHarness, DESKTOP, PHONE, presses, SMALL_PHONE } from './layout-harness.ts'
import { STATES } from './sweep-states.ts'

// Each state listed there, opened once at each of three widths, the themes alternating so a state
// is seen in both: no sideways scroll, no text field under 16px on a phone, and a 2px outline at
// each Tab stop (testing T23, design V18, V28). A browser zooms into a field whose text is under
// 16px, and a select's trigger is such a field.
const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

/** Every stop the key reaches before focus leaves the page, or, in a modal, comes round again. */
async function walk(page: Page, key: string): Promise<string[]> {
  const stops: string[] = []
  for (let stop = 0; stop < 40; stop++) {
    const [reached] = await presses(page, key, 1)
    if (reached === undefined || reached === 'body' || stops.includes(reached)) return stops
    stops.push(reached)
  }
  throw new Error(`${key} never left the page`)
}

/** Back out of wherever the state left focus, then forward through the whole page. */
async function tabStops(page: Page): Promise<string[]> {
  const back = await walk(page, 'Shift+Tab')
  return [...new Set([...back, ...(await walk(page, 'Tab'))])]
}

// A state that shows the Hub's refusal makes the browser log the refused request and the page log
// the failure it reads; anything else (a script error, a CSP block) is a problem (criterion 28).
const ANSWERED =
  /^(Failed to load resource: the server responded with a status of \d{3}|HubFailure: )/

// The pages are separate browser contexts and spend their time waiting on frames, so the cases
// share the machine's two cores instead of queueing behind each other.
const VIEWPORTS: Viewport[] = [DESKTOP, PHONE, SMALL_PHONE]

function smallFields(page: Page) {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        'textarea, [data-slot=select-trigger], input:not([type=checkbox], [type=radio], [type=file], [type=hidden], [type=range])',
      ),
    ]
      // Base UI keeps a hidden input for a select's or a slider's value, out of the Tab order.
      .filter((field) => field.tabIndex >= 0 && field.getAttribute('aria-hidden') !== 'true')
      .map((field) => ({
        field: field.getAttribute('aria-label') ?? field.id ?? field.outerHTML.slice(0, 60),
        size: Number.parseFloat(getComputedStyle(field).fontSize),
      }))
      .filter((one) => one.size < 16),
  )
}

// The router preloads a link's page once it keeps focus past its 50ms delay, so a Tab stop that
// lingers on the rail's Apps link asks the Hub for the Projects. The walk only lingers when the
// machine is slow; here every state lingers, and a state with no reply for it fails the run's
// unanswered check.
async function lingerOnApps(page: Page) {
  const link = page.locator('a[href$="/projects"]').first()
  if (!(await link.count())) return
  await page.clock.install()
  await link.focus()
  await page.clock.runFor(50)
  await page.evaluate(
    () =>
      new Promise((done) => {
        Object.assign(new Image(), { onload: done, onerror: done, src: '/' })
      }),
  )
}
describe('varredura', { concurrency: 4 }, () => {
  for (const [at, state] of STATES.entries()) {
    for (const [width, viewport] of VIEWPORTS.entries()) {
      const scheme = (at + width) % 2 === 0 ? 'light' : 'dark'
      test(`${state.name}, ${viewport.width}px, tema ${scheme}: sem rolagem lateral, sem campo pequeno no celular e foco visível em cada parada do Tab`, async () => {
        const page = await harness.open(state.path, {
          viewport,
          replies: state.replies,
          scheme,
          userAgent: state.userAgent,
        })
        await state.settle(page)
        const { scroll, inner } = await page.evaluate(() => ({
          scroll: document.documentElement.scrollWidth,
          inner: window.innerWidth,
        }))
        assert.ok(scroll <= inner, `the page scrolls sideways: ${scroll}px in ${inner}px`)
        if (viewport !== DESKTOP) assert.deepEqual(await smallFields(page), [])
        const stops = await tabStops(page)
        const flawed = stops.filter((stop) => !/ (solid 2px|halo|framed)( inside)?$/.test(stop))
        assert.deepEqual(flawed, [])
        assert.deepEqual(
          page.problems.filter((line) => !ANSWERED.test(line)),
          [],
        )
        if (viewport === DESKTOP) await lingerOnApps(page)
        await page.close()
      })
    }
  }
})

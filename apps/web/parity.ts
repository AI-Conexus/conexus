import type { Page } from 'playwright-core'
import type { Viewport } from './layout-harness.ts'

// "Igual ao protótipo", one test per approved capture (card #2265, founder's "9: A"), as Playwright
// Test's `test.fail()` but per element: each element that still differs names the unit or the card
// that closes it, and the measured differences must be exactly those.

/** A box in CSS pixels, as `getBoundingClientRect` gives it and as measured on the PNG. */
export type Box = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
 * One measured element. `box` is its edge on the PNG; for `text`, the ink of one line, of which only
 * the left and the middle compare (the ink is shorter than the line box the browser gives). A `page`
 * region sits under the prototype's own variant strip, which is no part of the screen: its height
 * is read from the capture's `anchor` down, on the PNG and on the page alike.
 */
export type Region = {
  readonly locator: string
  readonly box: Box
  readonly text?: true
  readonly page?: true
  /**
   * Sits in the middle of the room the page leaves from its top down to the sheet's bottom, which
   * the prototype's strip shortens: it moves by half of what the page's top moves.
   */
  readonly centered?: true
}

/**
 * A difference the founder accepted, in his words; `keys` are the elements it excuses and `shows`
 * the labels it lets a closed region draw beyond the prototype's, each as many times as listed.
 */
export type Accepted = {
  readonly what: string
  readonly words: string
  readonly link: `https://${string}`
  readonly keys: readonly string[]
  readonly shows?: readonly string[]
}

export type Capture = {
  /** The PNG's name in `conexus-notes`, without its extension. */
  readonly name: string
  readonly viewport: Viewport
  /** The harness state with the capture's shape of data (`sweep-states.ts`, or `parity-captures.ts`). */
  readonly state: string
  readonly regions: Readonly<Record<string, Region>>
  /** Region to the structure labels it shows, in order; never the text of the made-up data. */
  readonly labels: Readonly<Record<string, readonly string[]>>
  /** The labelled regions that draw nothing but structure and made-up data: a word in none of them is an extra element. */
  readonly closed?: readonly string[]
  /** The made-up data of a closed region, which is no structure (counts are always data). */
  readonly data?: readonly RegExp[]
  /** The `page` region the others' heights are read from. */
  readonly anchor?: string
  readonly accepted: readonly Accepted[]
  /** The elements that still differ, each with the unit or the card that closes it: `region` or `region:label`. */
  readonly waiting: Readonly<Record<string, `U${number}` | `#${number}`>>
}

const TOLERANCE = 4

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= TOLERANCE
}

function middle(box: Box): number {
  return box.y + box.height / 2
}

/** What the element draws: its border box, or for text the union of its line boxes. */
async function drawn(page: Page, region: Region): Promise<Box | undefined> {
  const found = page.locator(region.locator).first()
  if ((await found.count()) === 0 || !(await found.isVisible())) return undefined
  return found.evaluate((element, text) => {
    const rects = text
      ? (() => {
          const range = document.createRange()
          range.selectNodeContents(element)
          return [...range.getClientRects()].filter((rect) => rect.width > 0)
        })()
      : [element.getBoundingClientRect()]
    const left = Math.min(...rects.map((rect) => rect.left))
    const top = Math.min(...rects.map((rect) => rect.top))
    const right = Math.max(...rects.map((rect) => rect.right))
    const bottom = Math.max(...rects.map((rect) => rect.bottom))
    return { x: left, y: top, width: right - left, height: bottom - top }
  }, region.text === true)
}

/**
 * The words a region shows, in the document's order: each drawn piece of text and each field's
 * placeholder, with no soft hyphen and one space between words.
 */
async function wordsOf(page: Page, locator: string): Promise<readonly string[]> {
  const found = page.locator(locator).first()
  if ((await found.count()) === 0) return []
  const pieces = await found.evaluate((root) => {
    const shown: string[] = []
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT)
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node instanceof HTMLInputElement) shown.push(node.placeholder)
      else if (node.nodeType === Node.TEXT_NODE && node.parentElement?.checkVisibility() === true) {
        shown.push(node.textContent ?? '')
      }
    }
    return shown
  })
  return pieces.map((piece) => piece.replaceAll('­', '').replace(/\s+/g, ' ').trim()).filter(Boolean)
}

function matches(region: Region, measured: Box, origin: { png: number; page: number }): boolean {
  const { box } = region
  if (region.centered) {
    return (
      near(measured.x, box.x) &&
      near(measured.y, box.y - (origin.png - origin.page) / 2) &&
      near(measured.width, box.width) &&
      near(measured.height, box.height)
    )
  }
  const shift = region.page ? origin : { png: 0, page: 0 }
  if (region.text) {
    return near(measured.x, box.x) && near(middle(measured) - shift.page, middle(box) - shift.png)
  }
  return (
    near(measured.x, box.x) &&
    near(measured.y - shift.page, box.y - shift.png) &&
    near(measured.width, box.width) &&
    near(measured.height, box.height)
  )
}

/** Refuses a capture whose accepted difference has no words of the founder (criterion 2). */
function checkAccepted(capture: Capture): void {
  for (const row of capture.accepted) {
    if (row.words.trim() === '') {
      throw new Error(
        `${capture.name}: the accepted difference "${row.what}" has no founder's words`,
      )
    }
  }
}

/**
 * Measures the page and returns the keys of the elements that differ from the PNG: a region whose
 * box is off by more than 4px, or is missing; a structure label missing or out of order; a word an
 * extra element draws in a closed region (`region:+word`). Keys an accepted difference excuses are
 * left out, and one that excuses nothing is refused.
 */
export async function differencesOf(page: Page, capture: Capture): Promise<readonly string[]> {
  checkAccepted(capture)
  const boxes = new Map<string, Box | undefined>()
  for (const [key, region] of Object.entries(capture.regions)) {
    boxes.set(key, await drawn(page, region))
  }
  const anchor = capture.anchor === undefined ? undefined : capture.regions[capture.anchor]
  const anchored = capture.anchor === undefined ? undefined : boxes.get(capture.anchor)
  const origin = {
    png: anchor === undefined ? 0 : middle(anchor.box),
    page: anchored === undefined ? 0 : middle(anchored),
  }
  const differing: string[] = []
  for (const [key, region] of Object.entries(capture.regions)) {
    const measured = boxes.get(key)
    if (measured === undefined || !matches(region, measured, origin)) differing.push(key)
  }
  for (const [key, expected] of Object.entries(capture.labels)) {
    const region = capture.regions[key]
    if (region === undefined)
      throw new Error(`${capture.name}: labels of "${key}", which is no region`)
    const lines = await wordsOf(page, region.locator)
    let from = 0
    for (const label of expected) {
      const at = lines.indexOf(label, from)
      if (at === -1) differing.push(`${key}:${label}`)
      else from = at + 1
    }
    if (capture.closed?.includes(key)) {
      // Each label is allowed as many times as the prototype (or an accepted difference) draws it:
      // a second "Linhagem" is an extra element, whatever its name.
      const allowed = new Map<string, number>()
      for (const label of [...expected, ...capture.accepted.flatMap((row) => row.shows ?? [])]) {
        allowed.set(label, (allowed.get(label) ?? 0) + 1)
      }
      for (const line of lines) {
        const isData = /^\d+$/.test(line) || (capture.data ?? []).some((one) => one.test(line))
        if (isData) continue
        const left = allowed.get(line) ?? 0
        if (left === 0) differing.push(`${key}:+${line}`)
        else allowed.set(line, left - 1)
      }
    }
  }
  const all = new Set(differing)
  for (const row of capture.accepted) {
    for (const key of row.keys) {
      if (!all.has(key)) {
        throw new Error(
          `${capture.name}: the accepted difference "${row.what}" excuses "${key}", which does not differ`,
        )
      }
    }
  }
  const excused = new Set(capture.accepted.flatMap((row) => row.keys))
  return [...all].filter((key) => !excused.has(key)).toSorted()
}

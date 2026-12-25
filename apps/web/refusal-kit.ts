import assert from 'node:assert/strict'
import type { Locator, Page } from 'playwright-core'
import type { Replies } from './layout-harness.ts'
import { pointAndClick } from './layout-pointer.ts'

/** One refused write: the screen, the replies, the request refused and the control that sends it. */
export type Write = {
  title: string
  path: string
  replies: () => Replies
  refused: string
  /** Where on the control the press lands, as a share of its width; the middle by default. */
  at?: number
  control: (page: Page) => Promise<Locator>
}

export function many<T>(count: number, of: (at: string) => T): T[] {
  return Array.from({ length: count }, (_, index) => of(String(index + 1).padStart(2, '0')))
}

export async function reach(page: Page, control: Locator) {
  await control.scrollIntoViewIfNeeded()
  await pointAndClick(page, control)
}

/** The control at the bottom edge, as one who scrolled just far enough to reach it. */
export async function atBottomEdge(control: Locator) {
  await control.waitFor()
  await control.evaluate((one) => one.scrollIntoView({ block: 'end' }))
  return control
}

type Box = { x: number; y: number; width: number; height: number }

export async function boxOf(one: Locator): Promise<Box> {
  const box = await one.boundingBox()
  assert.ok(box !== null)
  return box
}

/** How far a point stands from a box: 0 inside it. */
export function clearance(point: { x: number; y: number }, box: Box): number {
  return Math.hypot(
    Math.max(box.x - point.x, 0, point.x - box.x - box.width),
    Math.max(box.y - point.y, 0, point.y - box.y - box.height),
  )
}

/** Every point of its height, at its middle, is the element itself: nothing clips or covers it. */
export async function assertInView(one: Locator, said: string) {
  const hidden = await one.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect()
    return [y + 2, y + height / 2, y + height - 2].filter((at) => {
      const hit = document.elementFromPoint(x + width / 2, at)
      return hit === null || !element.contains(hit)
    })
  })
  assert.deepEqual(hidden, [], `${said} não está à vista`)
}

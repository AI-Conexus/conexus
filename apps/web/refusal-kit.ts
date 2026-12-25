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

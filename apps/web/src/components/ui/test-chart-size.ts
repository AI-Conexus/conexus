import { vi } from 'vitest'

/** jsdom lays nothing out, and Recharts draws nothing in a box of no size. */
export function giveChartsASize() {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(0, 0, 600, 300),
  )
}

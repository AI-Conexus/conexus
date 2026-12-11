/** jsdom lays nothing out, and Recharts draws nothing in a box of no size. */
export function giveChartsASize() {
  HTMLElement.prototype.getBoundingClientRect = function sized() {
    return new DOMRect(0, 0, 600, 300)
  }
}

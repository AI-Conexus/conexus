import type { Locator, Page } from 'playwright-core'

/** A real pointer on the control (testing T31): its centre hits it, then it is clicked without `force`. */
export async function pointAndClick(page: Page, control: Locator): Promise<void> {
  await control.waitFor()
  // A page's view transition answers every point with the root until it ends.
  await page.waitForFunction(
    (one) => {
      if (one === null) return false
      const box = one.getBoundingClientRect()
      const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
      return at !== null && one.contains(at)
    },
    await control.elementHandle(),
    { timeout: 5_000 },
  )
  await control.click()
}

import type { RefObject } from 'react'
import { useEffect } from 'react'

/**
 * A screen that takes another's place inside the entry layout gives its new title the focus, so a
 * screen reader hears it. The page's first title takes none: the keyboard starts at the top.
 */
export function useTitleFocus(column: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = column.current
    if (!element) return
    let title = element.querySelector('h1')?.textContent
    const observer = new MutationObserver(() => {
      const heading = element.querySelector('h1')
      if (!heading || heading.textContent === title) return
      const first = title === undefined
      title = heading.textContent
      if (first) return
      heading.tabIndex = -1
      heading.focus({ preventScroll: true })
    })
    observer.observe(element, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [column])
}

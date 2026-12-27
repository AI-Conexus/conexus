import { useSyncExternalStore } from 'react'

// shadcn's `use-mobile` breakpoint. Read with useSyncExternalStore, not an effect, so the first
// paint at 390 px already has the drawer, not the sidebar a frame later.
const MOBILE = '(max-width: 767px)'

// Below Tailwind's `xl`: beside the frame's two sidebars, a list's columns no longer fit.
const BELOW_WIDE = '(max-width: 1279px)'

function subscriber(media: string) {
  return (changed: () => void): (() => void) => {
    const query = globalThis.matchMedia(media)
    query.addEventListener('change', changed)
    return () => query.removeEventListener('change', changed)
  }
}

const subscribe = subscriber(MOBILE)
const subscribeWide = subscriber(BELOW_WIDE)
function belowWide(): boolean {
  return globalThis.matchMedia(BELOW_WIDE).matches
}

/** Whether the screen is a phone's now, for a decision taken once, such as a route's redirect. */
export function isMobile(): boolean {
  return globalThis.matchMedia(MOBILE).matches
}

export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, isMobile)
}

export function useIsBelowWide(): boolean {
  return useSyncExternalStore(subscribeWide, belowWide)
}

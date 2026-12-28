import type { TargetAndTransition, Transition } from 'motion/react'
import { useSyncExternalStore } from 'react'

// The movements any screen may use, each written once under its name in DESIGN.md "Motion"
// (design V26). Under reduced motion a piece is where it ends, at once. The CSS times are in
// motion.css.

type Moving = { animate: TargetAndTransition; transition?: Transition }

const REDUCED = '(prefers-reduced-motion: reduce)'

function follows(change: () => void) {
  const list = globalThis.matchMedia?.(REDUCED)
  list?.addEventListener('change', change)
  return () => list?.removeEventListener('change', change)
}

function prefersReduced() {
  return globalThis.matchMedia?.(REDUCED).matches ?? false
}

/**
 * Whether nothing may move, read again when the person changes it with the page open. `motion`'s
 * `useReducedMotion` reads it once.
 */
export function useStill(): boolean {
  return useSyncExternalStore(follows, prefersReduced)
}

const EASE_ENTER = [0.22, 1, 0.36, 1] as const

/** `rise`: a section or card entering. */
export function useRise() {
  const still = useStill()
  return {
    initial: still ? false : { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.28, ease: EASE_ENTER },
  } as const
}

/** Past this row the rows enter together, so a long list is not waited for. */
const LAST_IN_TURN = 8

/** `stagger`: rows or pieces entering one after another. */
export function useStagger(index: number) {
  const still = useStill()
  return {
    initial: still ? false : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { delay: Math.min(index, LAST_IN_TURN) * 0.05 },
  } as const
}

/** `grow`: a bar filling once, by scale; `delay` in seconds, for one of several. */
export function useGrow(share: number, delay = 0) {
  const still = useStill()
  return {
    initial: still ? false : { scaleX: 0 },
    animate: { scaleX: share },
    transition: { type: 'spring', stiffness: 120, damping: 22, delay },
  } as const
}

/** `spring`: a piece sliding to its place from `x` pixels aside. */
export function useSlide(x: number, delay = 0) {
  const still = useStill()
  return {
    initial: still ? false : { opacity: 0, x },
    animate: { opacity: 1, x: 0 },
    transition: { type: 'spring', stiffness: 420, damping: 36, delay },
  } as const
}

/** `run`: the item in progress pulses while its work runs. */
export function useRunPulse(running: boolean): Moving {
  const still = useStill()
  if (!running || still) return { animate: { scale: 1 }, transition: { duration: 0 } }
  return {
    animate: { scale: [1, 1.08, 1] },
    transition: { duration: 0.8, repeat: Number.POSITIVE_INFINITY },
  }
}

/** `run`: a light crossing the item in progress. Undefined when nothing may move. */
export function useRunLight() {
  const still = useStill()
  if (still) return undefined
  return {
    initial: { x: '-100%' },
    animate: { x: '100%' },
    transition: { duration: 0.8, ease: 'linear', repeat: Number.POSITIVE_INFINITY },
  } as const
}

/** `run`: a ring leaving a dot while its work runs. Undefined when nothing may move. */
export function useRunRing(): Moving | undefined {
  const still = useStill()
  if (still) return undefined
  return {
    animate: { scale: [1, 2.2], opacity: [0.5, 0] },
    transition: { duration: 1.4, repeat: Number.POSITIVE_INFINITY },
  }
}

/** `run`: an arc of `length` advancing to its share; its dash is `length` long. */
export function useArc(length: number, share: number) {
  const still = useStill()
  return {
    initial: still ? false : { strokeDashoffset: length },
    animate: { strokeDashoffset: length * (1 - share) },
    transition: { duration: still ? 0 : 0.8, ease: EASE_ENTER },
  } as const
}

/** `run`: the shown item changing, 14px up. For a piece keyed inside `AnimatePresence`. */
export function useSwap() {
  const still = useStill()
  return {
    initial: still ? false : { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    exit: still ? { opacity: 1 } : { opacity: 0, y: -14 },
    transition: { duration: still ? 0 : 0.18 },
  } as const
}

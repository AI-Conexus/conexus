import type { TargetAndTransition, Transition } from 'motion/react'
import { animate, useReducedMotion } from 'motion/react'
import { useEffect, useState } from 'react'

// The movements any screen may use, each written once under its name in DESIGN.md "Motion"
// (design V26). Under reduced motion a piece is where it ends, at once. The CSS times are in
// motion.css.

type Moving = { animate: TargetAndTransition; transition?: Transition }

const EASE_ENTER = [0.22, 1, 0.36, 1] as const

/** `rise`: a section or card entering. */
export function useRise() {
  const still = useReducedMotion()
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
  const still = useReducedMotion()
  return {
    initial: still ? false : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { delay: Math.min(index, LAST_IN_TURN) * 0.05 },
  } as const
}

/** `grow`: a bar filling once, by scale; `delay` in seconds, for one of several. */
export function useGrow(share: number, delay = 0) {
  const still = useReducedMotion()
  return {
    initial: still ? false : { scaleX: 0 },
    animate: { scaleX: share },
    transition: { type: 'spring', stiffness: 120, damping: 22, delay },
  } as const
}

/** `spring`: a piece sliding to its place from `x` pixels aside. */
export function useSlide(x: number, delay = 0) {
  const still = useReducedMotion()
  return {
    initial: still ? false : { opacity: 0, x },
    animate: { opacity: 1, x: 0 },
    transition: { type: 'spring', stiffness: 420, damping: 36, delay },
  } as const
}

/** `run`: the item in progress pulses while its work runs. */
export function useRunPulse(running: boolean): Moving {
  const still = useReducedMotion()
  if (!running || still) return { animate: { scale: 1 } }
  return {
    animate: { scale: [1, 1.08, 1] },
    transition: { duration: 0.8, repeat: Number.POSITIVE_INFINITY },
  }
}

/** `run`: a light crossing the item in progress. Undefined when nothing may move. */
export function useRunLight() {
  const still = useReducedMotion()
  if (still) return undefined
  return {
    initial: { x: '-100%' },
    animate: { x: '100%' },
    transition: { duration: 0.8, ease: 'linear', repeat: Number.POSITIVE_INFINITY },
  } as const
}

/** `run`: a ring leaving a dot while its work runs. Undefined when nothing may move. */
export function useRunRing(): Moving | undefined {
  const still = useReducedMotion()
  if (still) return undefined
  return {
    animate: { scale: [1, 2.2], opacity: [0.5, 0] },
    transition: { duration: 1.4, repeat: Number.POSITIVE_INFINITY },
  }
}

/** `run`: an arc of `length` advancing to its share; its dash is `length` long. */
export function useArc(length: number, share: number) {
  const still = useReducedMotion()
  return {
    initial: still ? false : { strokeDashoffset: length },
    animate: { strokeDashoffset: length * (1 - share) },
    transition: { duration: still ? 0 : 0.8, ease: EASE_ENTER },
  } as const
}

/** `run`: the shown item changing, 14px up. For a piece keyed inside `AnimatePresence`. */
export function useSwap() {
  const still = useReducedMotion()
  return {
    initial: still ? false : { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    exit: still ? { opacity: 1 } : { opacity: 0, y: -14 },
    transition: { duration: still ? 0 : 0.18 },
  } as const
}

/** `turn`: a verdict entering from 96%, and its icon turning into place. */
export function useTurn() {
  const still = useReducedMotion()
  const spring = { type: 'spring', stiffness: 300, damping: 14 } as const
  return {
    block: {
      initial: still ? false : { opacity: 0, scale: 0.96 },
      animate: { opacity: 1, scale: 1 },
      transition: spring,
    },
    icon: {
      initial: still ? false : { rotate: -40, scale: 0.4 },
      animate: { rotate: 0, scale: 1 },
      transition: spring,
    },
  } as const
}

/** `pop`: a mark appearing from nothing. */
export function usePop() {
  const still = useReducedMotion()
  return {
    initial: still ? false : { scale: 0 },
    animate: { scale: 1 },
    transition: { type: 'spring', stiffness: 600, damping: 18 },
  } as const
}

/** `unfold`: a row opening by height and opacity. For a piece inside `AnimatePresence`. */
export function useUnfold() {
  const still = useReducedMotion()
  return {
    initial: still ? false : { height: 0, opacity: 0 },
    animate: { height: 'auto', opacity: 1 },
    exit: { height: 0, opacity: 0 },
    transition: { duration: still ? 0 : 0.26, ease: EASE_ENTER },
  } as const
}

/** `count`: a number counting up to `value`. */
export function useCount(value: number): number {
  const still = useReducedMotion()
  const [shown, setShown] = useState(still ? value : 0)
  useEffect(() => {
    if (still) return setShown(value)
    const counting = animate(0, value, { duration: 0.7, ease: EASE_ENTER, onUpdate: setShown })
    return () => counting.stop()
  }, [value, still])
  return shown
}

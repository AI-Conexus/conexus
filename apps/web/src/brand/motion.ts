import { useReducedMotion } from 'motion/react'

// The movements any screen may use, each written once under its name in DESIGN.md "Motion"
// (design V26). Under reduced motion a piece is where it ends, at once. The CSS times are in
// motion.css.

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

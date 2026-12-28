import { useReducedMotion } from 'motion/react'

// The Lab's movements, each written once under its name in DESIGN.md "Motion". Under reduced
// motion a piece is where it ends, at once.

const EASE_ENTER = [0.22, 1, 0.36, 1] as const

/** `lab-rise`: a section or card of the Lab entering. */
export function useRise() {
  const still = useReducedMotion()
  return {
    initial: still ? false : { opacity: 0, y: 10 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.28, ease: EASE_ENTER },
  } as const
}

/** Past this row the list's rows enter together, so a long list is not waited for. */
const LAST_IN_TURN = 8

/** `lab-stagger`: the list's rows, one after another. */
export function useStagger(index: number) {
  const still = useReducedMotion()
  return {
    initial: still ? false : { opacity: 0, y: 8 },
    animate: { opacity: 1, y: 0 },
    transition: { delay: Math.min(index, LAST_IN_TURN) * 0.05 },
  } as const
}

/** `lab-grow`: a bar filling once, by scale. */
export function useGrow(share: number) {
  const still = useReducedMotion()
  return {
    initial: still ? false : { scaleX: 0 },
    animate: { scaleX: share },
    transition: { type: 'spring', stiffness: 120, damping: 22 },
  } as const
}

import { useEffect, useRef } from 'react'
import { cn } from '../../platform/cn.ts'

// After SmoothUI's `number-flow` (educlopez/smoothui@dae24ee, MIT): the browser's own animation
// rolls each digit that changed, with no animation library. The reader hears the whole number once.

function roll(digit: Element, up: boolean) {
  const styles = getComputedStyle(digit)
  const duration = Number.parseFloat(styles.getPropertyValue('--duration-state'))
  // Under reduced motion the scale's durations are zero, and nothing rolls (design V26).
  if (!(duration > 0)) return
  digit.animate(
    [
      { transform: `translateY(${up ? 100 : -100}%)`, opacity: 0 },
      { transform: 'none', opacity: 1 },
    ],
    { duration, easing: styles.getPropertyValue('--ease-enter').trim() || 'ease-out' },
  )
}

/** A figure that rolls to its new value while the screen is open; the first one is just there. */
export function RollingNumber(props: { value: number; text: string; className?: string }) {
  const root = useRef<HTMLSpanElement>(null)
  const last = useRef(props)
  useEffect(() => {
    const before = last.current
    last.current = props
    if (before.value === props.value) return
    const digits = root.current?.querySelectorAll('[data-digit]') ?? []
    // Read from the right, so a unit stays a unit when the figure grows.
    const old = [...before.text].reverse()
    const now = [...props.text].reverse()
    for (const [at, digit] of [...digits].reverse().entries()) {
      if (old[at] !== now[at]) roll(digit, props.value > before.value)
    }
  }, [props])
  return (
    <span data-slot="rolling-number" className={cn('inline-flex tabular-nums', props.className)}>
      <span className="sr-only">{props.text}</span>
      <span ref={root} aria-hidden="true" className="inline-flex overflow-clip">
        {[...props.text].map((character, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a digit's identity is its place counted from the right, so units stay units when the figure grows.
          <span key={props.text.length - at} data-digit="" className="whitespace-pre">
            {character}
          </span>
        ))}
      </span>
    </span>
  )
}

import { cva } from 'class-variance-authority'
import type { PointerEvent, ReactNode } from 'react'
import { useRef } from 'react'

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h2 className="font-display text-title">{children}</h2>
}

// The fill that follows the pointer from row to row is SmoothUI's `fluid-hover-highlight`
// (educlopez/smoothui@dae24ee, MIT), its spring rewritten as a CSS transition in the control's
// time: one box that moves, so the rows need no hairline between them.
function useGlide() {
  const glide = useRef<HTMLLIElement>(null)
  function follow(event: PointerEvent<HTMLUListElement>) {
    const box = glide.current
    if (!(event.target instanceof Element) || event.pointerType === 'touch') return
    const row = event.target.closest('[data-slot="list-row"]')
    if (box === null || !(row instanceof HTMLElement)) return
    box.style.height = `${row.offsetHeight}px`
    box.style.translate = `0 ${row.offsetTop}px`
    box.style.opacity = '1'
  }
  function leave() {
    if (glide.current !== null) glide.current.style.opacity = '0'
  }
  return { glide, follow, leave }
}

export function List({ children }: { children: ReactNode }) {
  const { glide, follow, leave } = useGlide()
  return (
    <ul className="relative isolate flex flex-col" onPointerOver={follow} onPointerLeave={leave}>
      <li
        ref={glide}
        role="presentation"
        aria-hidden="true"
        data-slot="list-glide"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 rounded-control bg-surface-3 opacity-0 transition-[translate,height,opacity] duration-control ease-enter"
      />
      {children}
    </ul>
  )
}

export function Row({ children }: { children: ReactNode }) {
  return <li data-slot="list-row">{children}</li>
}

/** The line inside a `Row`: a `div` that wraps when it must, or a link that never does. */
export const rowBody = cva(
  'flex min-h-row-table items-center justify-between rounded-control px-md py-xs',
  {
    variants: {
      kind: {
        wrapping: 'flex-wrap gap-x-md gap-y-xs',
        link: 'gap-md',
      },
    },
  },
)

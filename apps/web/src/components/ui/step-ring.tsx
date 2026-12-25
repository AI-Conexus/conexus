import { cn } from '../../platform/cn.ts'

// After SmoothUI's `ai-tool-call` (educlopez/smoothui@dae24ee, MIT): one ring that changes
// behaviour instead of four icons, its motion rewritten as CSS. It is a sign beside a word, never
// instead of it (design V35), so a screen reader does not hear it.
export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'warning'

const FILL: Record<StepStatus, string> = {
  pending: '',
  running: '',
  done: 'text-success',
  failed: 'text-danger',
  warning: 'text-warning',
}

const GLYPH: Partial<Record<StepStatus, string>> = {
  done: 'M5.5 9.2l2.4 2.4 4.6-4.9',
  failed: 'M6.3 6.3l5.4 5.4M11.7 6.3l-5.4 5.4',
  warning: 'M9 5.4v4.2M9 12.4v.1',
}

export function StepRing(props: { status: StepStatus; className?: string }) {
  const glyph = GLYPH[props.status]
  return (
    <svg
      data-slot="step-ring"
      data-status={props.status}
      aria-hidden="true"
      viewBox="0 0 18 18"
      className={cn('size-4.5 shrink-0 fill-none', FILL[props.status], props.className)}
    >
      {glyph === undefined ? (
        <circle cx="9" cy="9" r="7" strokeWidth="2" className="stroke-line-strong/45" />
      ) : (
        <>
          <circle cx="9" cy="9" r="8" className="fill-current" />
          <path
            d={glyph}
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-surface"
          />
        </>
      )}
      {props.status === 'running' && (
        <circle
          cx="9"
          cy="9"
          r="7"
          strokeWidth="2"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray="30 70"
          className="origin-center stroke-accent motion-safe:animate-spin"
        />
      )}
    </svg>
  )
}

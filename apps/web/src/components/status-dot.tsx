import { motion } from 'motion/react'
import { useRunRing } from '../brand/motion.ts'
import { cn } from '../lib/cn.ts'

const TONES = {
  good: 'bg-success',
  bad: 'bg-danger',
  running: 'bg-accent-from',
  quiet: 'bg-line-strong',
} as const

export type Tone = keyof typeof TONES

/** A row's colour, always beside words that say the same; a running one sends a ring out. */
export function StatusDot({ tone }: { tone: Tone }) {
  const ring = useRunRing()
  return (
    <span aria-hidden="true" className="relative grid size-3 flex-none place-items-center">
      {tone === 'running' && ring && (
        <motion.span {...ring} className={cn('absolute inset-0 rounded-pill', TONES[tone])} />
      )}
      <span className={cn('size-2.5 rounded-pill', TONES[tone])} />
    </span>
  )
}

import { CheckIcon, MinusIcon, XIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useRunLight, useRunPulse, useStagger, useStill } from '../brand/motion.ts'
import { cn } from '../lib/cn.ts'

export type Cell = {
  key: string
  label: string
  state: 'waiting' | 'running' | 'right' | 'wrong' | 'none'
}

const FILL = {
  waiting: 'bg-surface-3 text-text-2',
  running: 'bg-surface-3 shadow-ring ring-2 ring-accent-from',
  right: 'bg-success/16 text-success-text',
  wrong: 'bg-danger/16 text-danger-text',
  none: 'bg-surface-4 text-text-2',
} as const

const DONE = { right: CheckIcon, wrong: XIcon, none: MinusIcon } as const

function OneCell({ cell, number, index }: { cell: Cell; number: number; index: number }) {
  const enter = useStagger(index)
  const pulse = useRunPulse(cell.state === 'running')
  const light = useRunLight()
  const Icon = cell.state === 'waiting' || cell.state === 'running' ? undefined : DONE[cell.state]
  return (
    <motion.li {...enter} aria-label={cell.label}>
      <motion.span
        {...pulse}
        className={cn(
          'relative grid h-9 place-items-center overflow-hidden rounded-control text-fact tabular-nums',
          FILL[cell.state],
        )}
      >
        {Icon ? <Icon aria-hidden="true" className="size-4" /> : number}
        {cell.state === 'running' && light && (
          <motion.span {...light} className="absolute inset-x-0 bottom-0 h-1 bg-accent-from" />
        )}
      </motion.span>
    </motion.li>
  )
}

/** One cell for each item of a long piece of work, eight to a row: waiting, running, done, or done with no answer. */
export function ProgressCells({ cells, label }: { cells: readonly Cell[]; label: string }) {
  // Remounted when the person turns motion off, so an entry under way stands at its end.
  const still = useStill()
  return (
    <ol key={String(still)} aria-label={label} className="grid w-full grid-cols-8 gap-xs">
      {cells.map((cell, at) => (
        <OneCell key={cell.key} cell={cell} number={at + 1} index={at} />
      ))}
    </ol>
  )
}

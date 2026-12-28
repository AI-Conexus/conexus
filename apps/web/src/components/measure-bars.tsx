import { ArrowDownRightIcon, ArrowUpRightIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useCount, useGrow } from '../brand/motion.ts'
import { cn } from '../lib/cn.ts'

type BarProps = {
  name: string
  value: number
  max: number
  shown: (value: number) => string
  strong?: boolean
}

function Bar({ name, value, max, shown, strong }: BarProps) {
  const grow = useGrow(max === 0 ? 0 : value / max)
  const counted = useCount(value)
  return (
    <div className="flex items-center gap-sm text-fact">
      <span className="w-16 flex-none truncate text-text-2">{name}</span>
      <span className="h-2.5 flex-1 overflow-hidden rounded-pill bg-surface-4">
        <motion.span
          {...grow}
          className={cn('block h-full origin-left', strong ? 'bg-text' : 'bg-line-strong')}
        />
      </span>
      <span className="w-20 flex-none text-right tabular-nums">{shown(counted)}</span>
    </div>
  )
}

/** One measure of two things, bar against bar, with how far the second moved and if that is good. */
export function MeasureBars({ name, change, bars }: Props) {
  const Arrow = change?.down ? ArrowDownRightIcon : ArrowUpRightIcon
  return (
    <div className="flex flex-col gap-xs">
      <div className="flex justify-between gap-sm text-label">
        <span>{name}</span>
        {change && (
          <span
            className={cn(
              'flex items-center gap-xs tabular-nums',
              change.good ? 'text-success-text' : 'text-danger-text',
            )}
          >
            <Arrow aria-hidden="true" className="size-3.5" />
            {change.words}
          </span>
        )}
      </div>
      {bars.map((bar) => (
        <Bar key={bar.name} {...bar} />
      ))}
    </div>
  )
}

type Props = {
  name: string
  change?: { words: string; good: boolean; down: boolean } | undefined
  bars: readonly BarProps[]
}

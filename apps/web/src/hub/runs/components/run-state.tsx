import { CircleAlertIcon, CircleCheckIcon, CircleIcon, CircleXIcon } from 'lucide-react'
import { cn } from '../../../platform/cn.ts'
import type { Pill } from '../utils/run-sentences.ts'

const MARKS = {
  success: { Icon: CircleCheckIcon, mark: 'text-success-text' },
  danger: { Icon: CircleXIcon, mark: 'text-danger-text' },
  warning: { Icon: CircleAlertIcon, mark: 'text-warning-text' },
  neutral: { Icon: CircleIcon, mark: 'text-text-2' },
} as const

/** A run's state: the sign of its tone and the words that say it, in ink on any row. */
export function RunState({ pill }: { pill: Pill }) {
  const { Icon, mark } = MARKS[pill.tone]
  return (
    <span className="flex min-w-0 items-center gap-sm">
      <Icon aria-hidden="true" className={cn('size-4 shrink-0', mark)} />
      <span className="min-w-0">{pill.text}</span>
    </span>
  )
}

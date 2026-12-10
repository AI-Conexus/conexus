import type { ReactNode } from 'react'
import { cn } from '../platform/cn.ts'

/**
 * One labelled fact of a `<dl>`: the label above its value on a phone, beside it from `sm`; `stacked`
 * keeps it above at every width, for a value that needs the whole row (a query, a table name).
 */
export function Fact(props: { label: string; stacked?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex flex-col gap-xs border-b border-line py-sm',
        !props.stacked && 'sm:flex-row sm:gap-lg',
      )}
    >
      <dt className={cn('text-text-2', !props.stacked && 'sm:w-44 sm:shrink-0')}>{props.label}</dt>
      <dd className="min-w-0 wrap-anywhere">{props.children}</dd>
    </div>
  )
}

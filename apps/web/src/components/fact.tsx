import type { ReactNode } from 'react'
import { cn } from '../platform/cn.ts'

/**
 * One labelled fact of a `<dl>`: the label above its value on a phone, beside it from `sm`; `stacked`
 * keeps it above at every width, for a value that needs the whole row (a query, a table name), and
 * `spread` sets label and value at the two ends of the row at every width, as a narrow card does.
 */
export function Fact(props: {
  label: string
  stacked?: boolean
  spread?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'flex gap-xs border-b border-line py-sm',
        props.spread ? 'justify-between gap-md' : 'flex-col',
        !props.stacked && !props.spread && 'sm:flex-row sm:gap-lg',
      )}
    >
      <dt className={cn('text-text-2', !props.stacked && !props.spread && 'sm:w-44 sm:shrink-0')}>
        {props.label}
      </dt>
      <dd className={cn('min-w-0 wrap-anywhere', props.spread && 'text-right')}>
        {props.children}
      </dd>
    </div>
  )
}

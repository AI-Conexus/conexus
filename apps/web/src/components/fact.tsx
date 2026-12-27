import type { ReactNode } from 'react'
import { cn } from '../platform/cn.ts'

/**
 * One labelled fact of a `<dl>`, with no hairline: the label quiet and the value at the row's end,
 * `row-dense` tall at least; `stacked` puts the value under its label, for one that needs the whole
 * row (a query, a table name).
 */
export function Fact(props: { label: string; stacked?: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'flex min-h-row-dense py-xs pointer-coarse:min-h-11',
        props.stacked ? 'flex-col' : 'flex-wrap items-center justify-between gap-x-lg',
      )}
    >
      <dt className="shrink-0 text-text-2">{props.label}</dt>
      <dd
        className={cn(
          'min-w-0 font-medium wrap-anywhere tabular-nums',
          !props.stacked && 'ml-auto text-right',
        )}
      >
        {props.children}
      </dd>
    </div>
  )
}

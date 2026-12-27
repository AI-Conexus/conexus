import type { ReactNode } from 'react'
import { cn } from '../platform/cn.ts'
import { Card } from './ui/card.tsx'

/** The class of a `SystemCard`'s link: its name, whose target stretches over the whole card. */
export const systemCardLink =
  'text-title after:absolute after:inset-0 after:rounded-card focus-visible:outline-transparent focus-visible:after:outline-2 focus-visible:after:outline-focus focus-visible:after:outline-solid'

/**
 * One system, connected or on offer, in a grid: its logo, name and type, what it brings, and at the
 * foot its state and one action. The whole card opens it, through `name`, a link drawn with
 * `systemCardLink`; the action stays its own target above it. `dimmed` is one not on offer yet.
 */
export function SystemCard(props: {
  logo: ReactNode
  name: ReactNode
  type?: string
  tags?: readonly string[]
  /** What stands between the tags and the foot: how it brings data, or how the copy is going. */
  children?: ReactNode
  state?: ReactNode
  action?: ReactNode
  dimmed?: boolean
}) {
  return (
    <Card
      data-slot="system-card"
      data-dimmed={props.dimmed ? '' : undefined}
      className={cn(
        'relative h-full w-full gap-md p-lg transition-shadow duration-control hover:shadow-2',
        props.dimmed && 'bg-surface-3 shadow-none hover:bg-surface-4 hover:shadow-none',
      )}
    >
      <div className="flex w-full items-center gap-md">
        <span
          className={cn(
            'grid size-11 shrink-0 place-items-center rounded-object bg-logo-plate shadow-1 [&_img]:size-6',
            props.dimmed && 'opacity-75',
          )}
        >
          {props.logo}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="wrap-anywhere">{props.name}</h3>
          {props.type !== undefined && <p className="text-label text-text-2">{props.type}</p>}
        </div>
      </div>
      {props.tags !== undefined && props.tags.length > 0 && (
        <ul className="flex flex-wrap gap-xs">
          {props.tags.map((tag) => (
            <li
              key={tag}
              className="rounded-pill bg-surface-3 px-sm py-0.5 text-eyebrow text-text-2"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}
      {props.children !== undefined && <div className="w-full text-label">{props.children}</div>}
      <div className="mt-auto flex min-h-control w-full items-center justify-between gap-sm">
        <div className="min-w-0 text-label">{props.state}</div>
        {props.action !== undefined && <div className="relative z-10">{props.action}</div>}
      </div>
    </Card>
  )
}

import type { CompanyNickname } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { cn } from '../lib/cn.ts'
import type { DataLayer } from '../lib/data-search.ts'

const SEPARATOR = ' · '

const TONES = {
  success: { text: 'text-success-text', dot: 'bg-success' },
  warning: { text: 'text-warning-text', dot: 'bg-warning' },
  danger: { text: 'text-danger-text', dot: 'bg-danger' },
  neutral: { text: 'text-text-2', dot: 'bg-text-2' },
} as const

/** The dot of a state's colour, before the words that say it too (design V35). */
export function StateDot(props: { tone: keyof typeof TONES }) {
  return (
    <span
      data-slot="state-dot"
      data-tone={props.tone}
      aria-hidden="true"
      className={cn('size-1.5 shrink-0 rounded-pill', TONES[props.tone].dot)}
    />
  )
}

/** The lake's layers in one card, in the order the data goes: a row on a wide screen, a column on a phone. */
export function LayerFlow(props: { labelledBy: string; apps: boolean; children: ReactNode }) {
  return (
    <section
      aria-labelledby={props.labelledBy}
      className={cn(
        'grid min-w-0 grid-cols-1 rounded-object border border-transparent bg-raised p-sm shadow-1',
        props.apps ? 'md:grid-cols-4' : 'md:grid-cols-3',
      )}
    >
      {props.children}
    </section>
  )
}

/**
 * One stage of the flow, which opens its layer in the Catálogo: its sign, joined to the next stage's
 * when `linked`, its name, how many tables, the state, and `overview`'s last write or `catalog`'s
 * description of the layer.
 */
export function LayerStage(props: {
  variant: 'overview' | 'catalog'
  title: string
  icon: ReactNode
  linked?: boolean
  /** The cable is lit only up to a next stage that is well: held or fallen, it stays grey. */
  lit?: boolean
  count: ReactNode
  state?: string
  tone?: keyof typeof TONES
  /** How many tables are still up to date, said in ink before a state that is not. */
  current?: string | null
  write?: string | null
  description?: string
  schema?: string
  search: { layer: DataLayer; folder?: string }
  company: CompanyNickname
}) {
  const overview = props.variant === 'overview'
  const tone = TONES[props.tone ?? 'neutral']
  return (
    <Link
      from="/$company"
      to="/$company/data/catalog"
      params={{ company: props.company }}
      search={props.search}
      className="flex min-w-0 gap-md rounded-card p-lg hover:bg-surface-3 focus-visible:outline-2 focus-visible:outline-accent focus-visible:-outline-offset-2 md:flex-col"
    >
      <span className="flex h-8 shrink-0 items-center gap-sm md:w-full">
        {props.icon}
        {props.linked === true && (
          <span
            data-slot="layer-cable"
            aria-hidden="true"
            className={cn(
              'h-0.5 flex-1 rounded-pill max-md:hidden',
              props.lit === true ? 'bg-layer-rim' : 'bg-line',
            )}
          />
        )}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-xs">
        <h3 className="font-semibold">{props.title}</h3>
        <p className="text-label text-text-2 tabular-nums">{props.count}</p>
        {props.state !== undefined && (
          <div className="flex items-baseline gap-sm text-label">
            <StateDot tone={props.tone ?? 'neutral'} />
            <p className="min-w-0">
              {props.current != null && (
                <span>
                  {props.current}
                  {SEPARATOR}
                </span>
              )}
              <span className={tone.text}>{props.state}</span>
            </p>
          </div>
        )}
        {overview && (props.write != null || props.schema !== undefined) && (
          <p className="text-fact text-text-2">
            {props.write}
            {props.write != null && props.schema !== undefined && SEPARATOR}
            {props.schema !== undefined && <span className="font-mono">{props.schema}</span>}
          </p>
        )}
        {!overview && props.description !== undefined && (
          <p className="text-fact text-text-2">{props.description}</p>
        )}
      </div>
    </Link>
  )
}

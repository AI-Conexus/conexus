import type { CompanyNickname } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { cn } from '../platform/cn.ts'
import type { DataLayer } from '../platform/data-search.ts'
import { Card } from './ui/card.tsx'

const SEPARATOR = ' · '

const TONES = {
  success: 'text-success-text',
  warning: 'text-warning-text',
  danger: 'text-danger-text',
  neutral: 'text-text-2',
} as const

/**
 * A layer of the lake, the same height as the ones beside it: `overview` (Visão geral) says how many
 * tables under the name, the state and the last write; `catalog` (the Catálogo's root) says the count
 * beside the name, the state and what the layer is.
 */
export function LayerCard(props: {
  variant: 'overview' | 'catalog'
  title: string
  icon: ReactNode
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
  const tone = props.tone ?? 'neutral'
  return (
    <Link
      from="/$company"
      to="/$company/data/catalog"
      params={{ company: props.company }}
      search={props.search}
      className="block h-full min-w-0 rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <Card className="h-full gap-sm rounded-object px-lg py-md transition-shadow hover:shadow-2">
        <div className="flex w-full items-center justify-between gap-sm">
          <h3 className="flex min-w-0 items-center gap-sm font-medium">
            {props.icon}
            {props.title}
          </h3>
          {!overview && (
            <span className="min-w-0 text-right text-label text-text-2 tabular-nums">
              {props.count}
            </span>
          )}
        </div>
        {overview && <p className="text-label text-text-2 tabular-nums">{props.count}</p>}
        {props.state !== undefined && (
          <p className="text-label">
            {props.current != null && (
              <span>
                {props.current}
                {SEPARATOR}
              </span>
            )}
            <span className={cn(TONES[tone])}>{props.state}</span>
          </p>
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
      </Card>
    </Link>
  )
}

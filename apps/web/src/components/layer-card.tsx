import type { CompanyNickname } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import type { DataLayer } from '../platform/data-search.ts'
import { Badge } from './ui/badge.tsx'
import { Card } from './ui/card.tsx'

export function LayerCard(props: {
  title: string
  icon: ReactNode
  count: string
  state?: string
  tone?: 'success' | 'warning' | 'danger' | 'neutral'
  write?: string | null
  description: string
  schema?: string
  search: { layer: DataLayer; folder?: string }
  company: CompanyNickname
}) {
  return (
    <Link
      from="/$company"
      to="/$company/data/catalog"
      params={{ company: props.company }}
      search={props.search}
      className="block min-w-0 rounded-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <Card className="h-full gap-sm rounded-object p-md transition-shadow hover:shadow-2">
        <div className="flex w-full items-center justify-between gap-sm">
          <h3 className="flex min-w-0 items-center gap-sm font-medium">
            {props.icon}
            {props.title}
          </h3>
          <span className="shrink-0 text-label text-text-2 tabular-nums">{props.count}</span>
        </div>
        {props.state !== undefined && <Badge tone={props.tone ?? 'neutral'}>{props.state}</Badge>}
        {props.write != null && <p className="text-label text-text-2">{props.write}</p>}
        <p className="text-label text-text-2">{props.description}</p>
        {props.schema !== undefined && (
          <p className="font-mono text-fact text-text-2">{props.schema}</p>
        )}
      </Card>
    </Link>
  )
}

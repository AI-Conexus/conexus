import type { ReactNode } from 'react'
import { useId } from 'react'
import { Card } from './ui/card.tsx'

/**
 * A system that needs the person: its stage, what happened and what it means, and the way out, with
 * what runs across under them. It decides nothing: the caller reads the state and gives the action.
 */
export function HealthCard(props: {
  stage: ReactNode
  title: string
  children: ReactNode
  actions?: ReactNode
  below?: ReactNode
}) {
  const id = useId()
  return (
    <Card
      data-slot="health-card"
      role="region"
      aria-labelledby={id}
      className="grid w-full items-center gap-x-lg gap-y-lg p-lg md:grid-cols-[auto_minmax(0,1fr)_auto]"
    >
      <div className="max-md:justify-self-start">{props.stage}</div>
      <div className="min-w-0">
        <h2 id={id} className="text-title text-balance">
          {props.title}
        </h2>
        <p className="max-w-wide text-text-2">{props.children}</p>
      </div>
      {props.actions !== undefined && <div className="flex flex-wrap gap-sm">{props.actions}</div>}
      {props.below !== undefined && <div className="min-w-0 md:col-span-3">{props.below}</div>}
    </Card>
  )
}

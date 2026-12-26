import type { ReactNode } from 'react'
import { Card } from './ui/card.tsx'

/**
 * The head of one system's page: what it is and what to do on the left, its picture on the tile's
 * fill on the right (first on a phone), and what runs across both under them.
 */
export function ObjectHero(props: {
  title: string
  /** The one line under the title. */
  lead?: ReactNode
  children?: ReactNode
  actions?: ReactNode
  picture: ReactNode
  below?: ReactNode
}) {
  return (
    <Card
      data-slot="object-hero"
      className="grid w-full grid-cols-1 items-stretch gap-0 overflow-hidden p-0 md:grid-cols-2"
    >
      <div className="flex min-w-0 flex-col items-start gap-lg p-lg md:p-xl">
        <div>
          <h1 className="font-display text-heading">{props.title}</h1>
          {props.lead !== undefined && <p className="text-body">{props.lead}</p>}
        </div>
        {props.children !== undefined && (
          <div className="max-w-column text-reading text-text-2">{props.children}</div>
        )}
        {props.actions !== undefined && (
          <div className="flex w-full flex-wrap gap-sm max-md:flex-col">{props.actions}</div>
        )}
      </div>
      <div className="grid min-h-36 place-items-center bg-surface-3 p-lg md:p-xl max-md:order-first">
        {props.picture}
      </div>
      {props.below !== undefined && (
        <div className="border-line border-t px-lg py-lg md:col-span-2 md:px-xl">{props.below}</div>
      )}
    </Card>
  )
}

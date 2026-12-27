import type { ReachTarget } from '@conexus/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { InfoIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'

/** Who stops and who starts reading the table with the move, by name, as the Hub works it out. */
function reachText(
  t: TFunction<'treatment'>,
  reach: Readonly<{ loses: readonly ReachTarget[]; gains: readonly ReachTarget[] }>,
): string {
  function named(targets: readonly ReachTarget[]) {
    return targets
      .map((target) => (target.kind === 'COMPANY' ? i18n.t('access:wholeCompany') : target.name))
      .join(', ')
  }
  return [
    reach.loses.length > 0 && t('move.loses', { names: named(reach.loses) }),
    reach.gains.length > 0 && t('move.gains', { names: named(reach.gains) }),
    t('move.marksGo'),
  ]
    .filter(Boolean)
    .join(' ')
}

/** The new SQL name, with the folder it takes on marked. */
function NewName({ name }: { name: string }) {
  const start = name.indexOf('.') + 1
  const end = name.lastIndexOf('__') + 2
  if (end <= start + 1) return name
  return (
    <>
      {name.slice(0, start)}
      <mark className="rounded-sm bg-accent-soft text-text">{name.slice(start, end)}</mark>
      {name.slice(end)}
    </>
  )
}

/** What the move does: the table's name before and after, and who stops and starts reading it. */
export function MoveOutcome(props: {
  from: string
  to: string
  reach: UseQueryResult<Parameters<typeof reachText>[1]>
}) {
  const { t } = useTranslation('treatment')
  const { reach } = props
  return (
    <div className="flex flex-col gap-sm">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-md gap-y-xs rounded-card bg-surface-3 p-md">
        <dt className="text-label text-text-2">{t('move.before')}</dt>
        <dd className="wrap-anywhere font-mono text-fact text-text-2">{props.from}</dd>
        <dt className="text-label text-text-2">{t('move.after')}</dt>
        <dd className="wrap-anywhere font-mono text-fact">
          <NewName name={props.to} />
        </dd>
      </dl>
      {reach.isLoading && <Skeleton className="h-6 w-full" />}
      {reach.isSuccess && (
        <p className="flex gap-sm text-text-2">
          <InfoIcon aria-hidden="true" className="mt-xs size-4 shrink-0" />
          <span className="wrap-break-word min-w-0">{reachText(t, reach.data)}</span>
        </p>
      )}
    </div>
  )
}

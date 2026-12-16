import type { CompanyId, LakeRun, LakeTableSummary } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../platform/cn.ts'
import { clockOf } from '../../../platform/dates.ts'
import { lakeTableRunsQuery } from '../api/lake-queries.ts'

/** How a round stands, in the words of its badge. */
const OUTCOME = {
  RUNNING: 'connectors:run.running',
  COMPLETE: 'connectors:run.upToDate',
  ERROR: 'connectors:run.withError',
  INTERRUPTED: 'connectors:run.interrupted',
} as const satisfies Record<LakeRun['outcome'], string>

const TONE: Record<LakeRun['outcome'], string> = {
  RUNNING: 'bg-surface-3',
  COMPLETE: 'bg-success/50',
  ERROR: 'bg-danger',
  INTERRUPTED: 'bg-surface-3',
}

/**
 * Today's rounds of a copied table as a strip, oldest first: one bar each, green when it finished,
 * red when it failed, each saying its hour and how it ended.
 */
export function DayStrip(props: { companyId: CompanyId; table: LakeTableSummary }) {
  const { t } = useTranslation(['copies', 'connectors'])
  const running = props.table.lastRun?.outcome === 'RUNNING'
  const runs = useQuery(lakeTableRunsQuery(props.companyId, props.table.id, running))
  const today = new Date().toDateString()
  const shown = (runs.data ?? [])
    .filter((run) => new Date(run.startedAt).toDateString() === today)
    .toReversed()
  if (shown.length === 0) return null
  return (
    <section
      aria-label={t('table.today', { count: shown.length })}
      className="flex flex-col gap-sm"
    >
      <h2 className="text-text-2">{t('table.today', { count: shown.length })}</h2>
      <ol className="flex gap-xs">
        {shown.map((run) => {
          const said = t('table.dayRun', {
            clock: clockOf(run.startedAt),
            outcome: t(OUTCOME[run.outcome]),
          })
          return (
            <li
              key={run.id}
              title={said}
              className={cn('h-5 min-w-0 flex-1 rounded-control', TONE[run.outcome])}
            >
              <span className="sr-only">{said}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

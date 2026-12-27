import type { CompanyId, LakeRun, LakeTableName, LakeTableSummary } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../platform/cn.ts'
import { clockOf } from '../../../platform/dates.ts'
import { treatedTableRunsQuery } from '../../transformation/api/queries.ts'
import { runText } from '../../transformation/utils/run-sentences.ts'
import { lakeTableRunsQuery } from '../api/lake-queries.ts'

/** How a round stands, in the words of its badge. */
const OUTCOME = {
  RUNNING: 'connectors:run.running',
  COMPLETE: 'connectors:run.upToDate',
  ERROR: 'connectors:run.withError',
  INTERRUPTED: 'connectors:run.interrupted',
} as const satisfies Record<LakeRun['outcome'], string>

const GREY = 'bg-surface-3'
const GREEN = 'bg-success/50'
const RED = 'bg-danger'

const TONE: Record<LakeRun['outcome'], string> = {
  RUNNING: GREY,
  COMPLETE: GREEN,
  ERROR: RED,
  INTERRUPTED: GREY,
}

/** One run of today in the strip: when it started and how it ended, in words and in colour. */
type Bar = Readonly<{ id: string; startedAt: string; outcome: string; tone: string }>

function isToday(instant: string): boolean {
  return new Date(instant).toDateString() === new Date().toDateString()
}

/**
 * Today's runs of a table as a strip under its heading, oldest first: one bar each, green when it
 * finished, red when it failed, each saying its hour and how it ended. `bars` come newest first.
 */
function Strip(props: { bars: readonly Bar[] }) {
  const { t } = useTranslation('copies')
  const shown = props.bars.filter((bar) => isToday(bar.startedAt)).toReversed()
  if (shown.length === 0) return null
  return (
    <section
      aria-label={t('table.today', { count: shown.length })}
      className="flex flex-col gap-sm"
    >
      <h2 className="text-text-2">{t('table.today', { count: shown.length })}</h2>
      <ol className="flex gap-xs">
        {shown.map((bar) => {
          const said = t('table.dayRun', { clock: clockOf(bar.startedAt), outcome: bar.outcome })
          return (
            <li
              key={bar.id}
              title={said}
              className={cn('h-5 min-w-0 flex-1 rounded-control', bar.tone)}
            >
              <span className="sr-only">{said}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** Today's rounds of a copied table; nothing while none ran today. */
export function DayStrip(props: { companyId: CompanyId; table: LakeTableSummary }) {
  const { t } = useTranslation(['copies', 'connectors'])
  const running = props.table.lastRun?.outcome === 'RUNNING'
  const runs = useQuery(lakeTableRunsQuery(props.companyId, props.table.id, running))
  const bars = (runs.data ?? []).map((run) => ({
    id: run.id,
    startedAt: run.startedAt,
    outcome: t(OUTCOME[run.outcome]),
    tone: TONE[run.outcome],
  }))
  return <Strip bars={bars} />
}

/** Today's runs of a treated table, or the sentence that none ran today or ever. */
export function TreatedDayStrip(props: {
  companyId: CompanyId
  layer: 'silver' | 'gold'
  name: LakeTableName
}) {
  const { t } = useTranslation('copies')
  const runs = useQuery(treatedTableRunsQuery(props.companyId, props.layer, props.name))
  if (runs.isPending) return <Skeleton className="h-12 w-full" />
  if (runs.isError) {
    return <ReadFailure text={t('table.runsFailed')} onRetry={() => void runs.refetch()} />
  }
  if (!runs.data.some((run) => isToday(run.startedAt))) {
    return <Empty>{runs.data.length > 0 ? t('runs.noneToday') : t('runs.never')}</Empty>
  }
  const bars = runs.data.map((run) => ({
    id: run.run,
    startedAt: run.startedAt,
    outcome: runText(run.result),
    tone: run.result.status === 'BUILT' ? GREEN : run.result.status === 'SKIPPED' ? GREY : RED,
  }))
  return <Strip bars={bars} />
}

import type {
  CompanyId,
  ConnectionId,
  ConnectorEntry,
  DataRun,
  LakeTablesOfConnection,
} from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { CheckIcon, ChevronRightIcon, CircleDashedIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../platform/cn.ts'
import { clockOf, count } from '../../../platform/dates.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { dataRunsQuery } from '../../runs/api/queries.ts'
import type { CopyRun } from '../../runs/utils/run-sentences.ts'
import { pillOf } from '../../runs/utils/run-sentences.ts'
import { useMay } from '../utils/member.ts'
import type { DayLine } from '../utils/source-day.ts'
import { dayLines } from '../utils/source-day.ts'

const companyRoute = getRouteApi('/_app/$company')

/** Beside a fall that still stands, toward the remedy above, for who has it; never read aloud. */
const POINTS_UP = ' ↑'

function copiesOf(runs: readonly DataRun[], connectionId: ConnectionId): CopyRun[] {
  return runs.flatMap((run) =>
    run.kind === 'copy' && run.connection.id === connectionId ? [run] : [],
  )
}

/** The rounds a table still ends on fallen. */
function standingFalls(tables: LakeTablesOfConnection['tables']): ReadonlySet<string> {
  return new Set(
    tables.flatMap(({ copy }) =>
      copy.kind === 'MARKED' && copy.lastRun?.outcome === 'ERROR' ? [copy.lastRun.id] : [],
    ),
  )
}

/** "09:10", or "06:00–09:00" for a line that spans more than one round. */
function hoursOf(line: DayLine): string {
  if (line.kind === 'arrived' && line.from !== line.to) {
    return `${clockOf(line.from)}–${clockOf(line.to)}`
  }
  if (line.kind === 'arrived') return clockOf(line.to)
  return clockOf(line.kind === 'fell' ? line.at : line.run.run.startedAt)
}

function Mark({ line }: { line: DayLine }) {
  const Icon =
    line.kind === 'arrived'
      ? CheckIcon
      : line.kind === 'fell'
        ? TriangleAlertIcon
        : CircleDashedIcon
  return (
    <span
      className={cn(
        'inline-flex size-6 shrink-0 items-center justify-center rounded-pill bg-surface-3',
        line.kind === 'arrived' && 'text-success-text',
        line.kind === 'fell' && 'bg-danger/10 text-danger-text',
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
    </span>
  )
}

/** The way from a line to its run in Execuções, which says what it did and lets it run again. */
function Open({ run }: { run: CopyRun }) {
  const { t } = useTranslation('copies')
  const { company } = companyRoute.useParams()
  return (
    <Link
      to="/$company/data/runs"
      params={{ company }}
      search={{ run: run.run.id }}
      aria-label={`${t('sources.day.open')} ${clockOf(run.run.startedAt)}`}
      className={cn(buttonVariants({ variant: 'ghost' }), 'shrink-0')}
    >
      {t('sources.day.open')}
      <ChevronRightIcon aria-hidden="true" />
    </Link>
  )
}

function Line(props: { line: DayLine; entry: ConnectorEntry; last: boolean }) {
  const { t } = useTranslation('copies')
  const may = useMay()
  const { line, entry } = props
  let said: ReactNode
  if (line.kind === 'arrived') {
    said = t('sources.day.arrived', {
      count: line.rows,
      rows: count(line.rows),
      system: entry.name,
    })
  } else if (line.kind === 'fell') {
    said = line.stillDown ? (
      <>
        {t('sources.day.fell')}
        {may.manageCopies && <span aria-hidden="true">{POINTS_UP}</span>}
      </>
    ) : (
      t('sources.day.recovered')
    )
  } else {
    said = pillOf(line.run).text
  }
  return (
    <li className="relative flex items-start gap-md pb-lg">
      <span className="w-16 shrink-0 pt-xs text-right text-label text-text-2 tabular-nums">
        {hoursOf(line)}
      </span>
      {!props.last && (
        <span aria-hidden="true" className="absolute top-7 bottom-1 left-23 w-px bg-line" />
      )}
      <Mark line={line} />
      <div
        className={cn(
          'flex min-w-0 flex-1 flex-wrap items-center gap-x-md gap-y-xs',
          line.kind === 'fell' && 'rounded-card border border-danger/40 bg-danger/10 p-md',
        )}
      >
        <ConnectorLogo entry={entry} small />
        <span className="min-w-0 flex-1 wrap-anywhere font-medium">{said}</span>
        <Open run={line.run} />
      </div>
    </li>
  )
}

/** "O dia": what today's copies of this connection did, newest first, each line with its way to the run. */
export function SourceDay(props: {
  companyId: CompanyId
  connectionId: ConnectionId
  entry: ConnectorEntry
  /** The connection's tables, empty while unread. */
  tables: LakeTablesOfConnection['tables']
}) {
  const { t } = useTranslation('copies')
  const read = useQuery(dataRunsQuery(props.companyId))
  if (read.isPending) return <Skeleton className="h-32 w-full" />
  if (read.data === undefined) {
    return <ReadFailure text={t('sources.failed')} onRetry={() => void read.refetch()} />
  }
  const copies = copiesOf(read.data.runs, props.connectionId)
  const lines = dayLines(copies, standingFalls(props.tables))
  if (lines.length === 0) return <Empty>{t('sources.day.none')}</Empty>
  return (
    <ul className="flex flex-col">
      {lines.map((line, at) => (
        <Line
          key={line.run.run.id}
          line={line}
          entry={props.entry}
          last={at === lines.length - 1}
        />
      ))}
    </ul>
  )
}

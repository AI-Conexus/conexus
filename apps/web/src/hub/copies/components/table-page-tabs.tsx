import type { CompanyId, ReadAnswer } from '@conexus/hub-api'
import type { UseQueryResult } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { ColumnsTable } from '../../../components/columns-table.tsx'
import type { GridSelection } from '../../../components/data-grid.tsx'
import { DataGrid } from '../../../components/data-grid.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { clockOf } from '../../../platform/dates.ts'
import { freshnessText, neverText } from '../../../platform/freshness.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { answerSentence, firstRowsQuery } from '../../../platform/lake-read.ts'
import { WhoReads } from '../../access/components/who-reads.tsx'
import { useAccessData } from '../../access/hooks/use-access-data.ts'
import type { Place } from '../../access/utils/reach.ts'
import { treatedTableRunsQuery } from '../../treatment/api/queries.ts'
import { Refs } from '../../treatment/components/table-refs.tsx'
import { Runs as TreatedTableRuns } from '../../treatment/components/treatment-sections.tsx'
import { Tests } from '../../treatment/components/treated-tests.tsx'
import { runText } from '../../treatment/utils/run-sentences.ts'
import { useMay } from '../utils/member.ts'
import { DayStrip } from './day-strip.tsx'
import { Runs } from './lake-runs.tsx'
import { missingOf } from './table-page-parts.tsx'
import type { TableView } from './table-page-view.ts'

/**
 * The first rows of the table. A table no run has written has no file in the lake, so it is not
 * read; the lake not holding a table the page found in the person's own list means the same.
 */
function rowsQuery(companyId: CompanyId, view: TableView, enabled = true) {
  return {
    ...firstRowsQuery(companyId, view.sqlName),
    enabled: enabled && view.freshness.lastRun !== null,
  }
}

/** What the Linhas tab says in place of its grid, which draws edge to edge, in the page's padding. */
function NoGrid(props: { view: TableView; rows: UseQueryResult<ReadAnswer> }) {
  const { view, rows } = props
  function retry() {
    void rows.refetch()
  }
  const said =
    view.freshness.lastRun === null || rows.data?.kind === 'NOT_IN_CATALOG' ? (
      <Empty>{neverText(view.layer)}</Empty>
    ) : rows.isError ? (
      <ReadFailure text={sentenceOf(rows.error)} onRetry={retry} />
    ) : rows.data !== undefined && rows.data.kind !== 'ROWS' ? (
      <ReadFailure text={answerSentence(rows.data, 'TABLE')} onRetry={retry} />
    ) : (
      <Skeleton className="h-48 w-full" />
    )
  return <div className="px-lg py-lg md:px-xl">{said}</div>
}

export function RowsTab(props: {
  companyId: CompanyId
  view: TableView
  onSelect: (selection: GridSelection) => void
}) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const rows = useQuery(rowsQuery(companyId, view))
  if (rows.data?.kind !== 'ROWS' || view.freshness.lastRun === null) {
    return <NoGrid view={view} rows={rows} />
  }
  const answer = rows.data
  const columns = answer.columns.map((column) => {
    const known = view.columns.find((one) => one.name === column.name)
    return { name: column.name, type: known?.type ?? column.type }
  })
  return (
    <DataGrid
      label={view.sqlName}
      columns={columns}
      rows={answer.rows}
      total={view.total}
      freshness={freshnessText(view.freshness)}
      written={view.writtenAt === null ? null : clockOf(view.writtenAt)}
      more={
        <Link
          from="/$company"
          to="/$company/data/explorer"
          search={{ table: view.sqlName }}
          className="underline-offset-2 hover:underline"
        >
          {t('table.moreInQueries')}
        </Link>
      }
      onSelect={props.onSelect}
    />
  )
}

export function ColumnsTab(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  // A Prata table lists its columns; an Ouro one's come with its rows.
  const rows = useQuery(rowsQuery(companyId, view, view.columns.length === 0))
  const columns =
    view.columns.length > 0
      ? view.columns
      : rows.data?.kind === 'ROWS'
        ? rows.data.columns.map((column) => ({
            name: column.name,
            type: column.type,
            description: null,
          }))
        : []
  const missing = missingOf(view)
  if (columns.length === 0) return <Empty>{missing ?? t('table.emptyColumns')}</Empty>
  return (
    <div className="flex flex-col gap-md">
      {missing !== null && <p className="max-w-message text-text-2">{missing}</p>}
      <ColumnsTable
        label={t('columns.label')}
        heads={[t('columns.column'), t('columns.type'), t('columns.description')]}
        columns={columns}
        padded
      />
    </div>
  )
}

export function LineageTab(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  return (
    <div className="flex flex-col gap-xl">
      <section className="flex flex-col gap-sm">
        <SectionTitle>{t('table.fromWhere')}</SectionTitle>
        <Refs companyId={companyId} refs={view.from} none={t('table.noFrom')} />
      </section>
      {view.readBy !== null && (
        <section className="flex flex-col gap-sm">
          <SectionTitle>{t('table.readBy')}</SectionTitle>
          <Refs companyId={companyId} refs={view.readBy} none={t('table.noReadBy')} />
        </section>
      )}
    </div>
  )
}

function TreatedRuns(props: { companyId: CompanyId; view: TableView; today?: boolean }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const layer = view.layer === 'gold' ? 'gold' : 'silver'
  const runs = useQuery(treatedTableRunsQuery(companyId, layer, view.name))
  if (runs.isPending) return <Skeleton className="h-24 w-full" />
  if (runs.isError) {
    return <ReadFailure text={t('table.runsFailed')} onRetry={() => void runs.refetch()} />
  }
  const shown =
    props.today === true
      ? runs.data.filter(
          (run) => new Date(run.startedAt).toDateString() === new Date().toDateString(),
        )
      : runs.data
  if (shown.length === 0) {
    return (
      <Empty>
        {props.today === true && runs.data.length > 0 ? t('runs.noneToday') : t('runs.never')}
      </Empty>
    )
  }
  return (
    <ul className="flex flex-col divide-y divide-line">
      {shown.map((run) => (
        <li key={run.run} className="flex flex-wrap items-center gap-x-md gap-y-xs px-sm py-md">
          <span className="text-text-2 tabular-nums">{clockOf(run.startedAt)}</span>
          <span
            className={
              run.result.status === 'FAILED' || run.result.status === 'HELD'
                ? 'text-danger-text'
                : undefined
            }
          >
            {runText(run.result)}
          </span>
        </li>
      ))}
    </ul>
  )
}

export function RunsTab(props: { companyId: CompanyId; view: TableView }) {
  const { companyId, view } = props
  if (view.bronze !== null) {
    return (
      <Runs
        companyId={companyId}
        table={view.bronze}
        named={view.named}
        system={view.system ?? ''}
        tables={view.tablesInRound}
        running={view.bronze.lastRun?.outcome === 'RUNNING'}
      />
    )
  }
  return (
    <TreatedTableRuns
      companyId={companyId}
      layer={view.layer === 'gold' ? 'gold' : 'silver'}
      name={view.name}
    />
  )
}

export function QualityTab(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  if (view.bronze !== null) {
    return (
      <div className="flex flex-col gap-xl">
        <DayStrip companyId={companyId} table={view.bronze} />
        <Empty>{t('table.qualityBronze')}</Empty>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-xl">
      <TreatedRuns companyId={companyId} view={view} today />
      <Tests
        companyId={companyId}
        is={(one) => one.layer === view.layer && one.name === view.name}
      />
    </div>
  )
}

function WhoReadsHere(props: { companyId: CompanyId; place: Place }) {
  const data = useAccessData(props.companyId)
  return <WhoReads companyId={props.companyId} data={data} place={props.place} />
}

export function AccessTab(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const may = useMay()
  const place = view.place
  return (
    <div className="flex flex-col gap-md">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <SectionTitle>{t('table.whoReads')}</SectionTitle>
        {may.manageDataGrants && (
          <Link
            from="/$company"
            to="/$company/settings/access"
            search={{ tab: 'resource', layer: view.layer, table: view.name }}
            className={buttonVariants()}
          >
            {t('table.giveAccess')}
          </Link>
        )}
      </div>
      {may.manageDataGrants ? (
        <Suspense fallback={<Skeleton className="h-24 w-full" />}>
          <WhoReadsHere companyId={companyId} place={place} />
        </Suspense>
      ) : (
        <Empty>{t('table.whoReadsNone')}</Empty>
      )}
    </div>
  )
}

/** How many columns the tab names: an Ouro table lists none, so its rows carry them. */
export function useColumnCount(companyId: CompanyId, view: TableView): number {
  const rows = useQuery(rowsQuery(companyId, view, view.columns.length === 0))
  if (view.columns.length > 0) return view.columns.length
  return rows.data?.kind === 'ROWS' ? rows.data.columns.length : 0
}

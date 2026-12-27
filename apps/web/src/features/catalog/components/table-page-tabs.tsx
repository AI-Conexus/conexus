import type { CompanyId, ReadAnswer } from '@conexus/contracts'
import type { UseQueryResult } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { ColumnsTable } from '../../../components/columns-table.tsx'
import type { GridSelection } from '../../../components/data-grid.tsx'
import { DataGrid, GridFoot } from '../../../components/data-grid.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { buttonVariants, quietLink } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { clockOf, count } from '../../../platform/dates.ts'
import { neverText } from '../../../platform/freshness.ts'
import { sentenceOf } from '../../../platform/hub.ts'
import { answerSentence, firstRowsQuery } from '../../../platform/lake-read.ts'
import type { TableTab } from '../../../platform/table-search.ts'
import { WhoReads } from '../../access/components/who-reads.tsx'
import { useAccessData } from '../../access/hooks/use-access-data.ts'
import type { Place } from '../../access/utils/reach.ts'
import { Refs } from '../../transformation/components/table-refs.tsx'
import { Tests } from '../../transformation/components/treated-tests.tsx'
import { Runs as TreatedTableRuns } from '../../transformation/components/treatment-sections.tsx'
import { useMay } from '../utils/member.ts'
import { DayStrip, TreatedDayStrip } from './day-strip.tsx'
import { Runs } from './lake-runs.tsx'
import { missingOf } from './table-page-parts.tsx'
import type { TableView } from './table-page-view.ts'

/**
 * The first rows of the table. A table no run has written has no file in the lake, so it is not
 * read; the lake not holding a table the page found in the person's own list means the same.
 */
function rowsQuery(companyId: CompanyId, view: TableView, enabled = true) {
  return {
    ...firstRowsQuery(companyId, view.sqlName, view.writtenAt),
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

/** When the rows on screen were written, from what the Linhas tab read; it asks the lake nothing. */
export function useWritten(companyId: CompanyId, view: TableView): string | null {
  const rows = useQuery({ ...rowsQuery(companyId, view), enabled: false })
  // The lake's copy time comes from the same record; it covers a table read older than its rows.
  const copiedAt = rows.data?.kind === 'ROWS' ? rows.data.copiedAt : null
  const writtenAt = view.writtenAt ?? copiedAt
  return writtenAt === null ? null : clockOf(writtenAt)
}

/** Beside the tab strip while the rows are open: how many there are and the way to read more. */
export function RowsSummary(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const rows = useQuery(rowsQuery(companyId, view))
  if (rows.data?.kind !== 'ROWS' || view.freshness.lastRun === null) return null
  return (
    <GridFoot
      total={view.total}
      shown={rows.data.rows.length}
      more={
        <Link
          from="/$company"
          to="/$company/data/queries"
          search={{ table: view.sqlName }}
          className={`${quietLink} inline-flex items-center`}
        >
          {t('table.moreInQueries')}
          <ChevronRightIcon aria-hidden="true" className="inline size-3.5" />
        </Link>
      }
    />
  )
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
    <DataGrid label={view.sqlName} columns={columns} rows={answer.rows} onSelect={props.onSelect} />
  )
}

type Columns =
  | { kind: 'KNOWN'; columns: TableView['columns'] }
  | { kind: 'READING' }
  | { kind: 'UNREAD'; text: string; retry: () => void }

/** The table's columns: a Prata or copied table lists them; an Ouro one's come with its rows. */
function useColumns(companyId: CompanyId, view: TableView): Columns {
  const rows = useQuery(rowsQuery(companyId, view, view.columns.length === 0))
  function retry() {
    void rows.refetch()
  }
  if (view.columns.length > 0) return { kind: 'KNOWN', columns: view.columns }
  if (rows.data?.kind === 'ROWS') {
    const columns = rows.data.columns.map(({ name, type }) => ({ name, type, description: null }))
    return { kind: 'KNOWN', columns }
  }
  if (rows.isError) return { kind: 'UNREAD', text: sentenceOf(rows.error), retry }
  if (rows.data !== undefined && rows.data.kind !== 'NOT_IN_CATALOG') {
    return { kind: 'UNREAD', text: answerSentence(rows.data, 'TABLE'), retry }
  }
  // A table no run has written is not read at all, so it has no columns to wait for.
  return rows.isLoading ? { kind: 'READING' } : { kind: 'KNOWN', columns: [] }
}

export function ColumnsTab(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const read = useColumns(companyId, view)
  if (read.kind === 'READING') return <Skeleton className="h-24 w-full" />
  if (read.kind === 'UNREAD') return <ReadFailure text={read.text} onRetry={read.retry} />
  const missing = missingOf(view)
  if (read.columns.length === 0) return <Empty>{missing ?? t('table.emptyColumns')}</Empty>
  return (
    <div className="flex flex-col gap-md">
      {missing !== null && <p className="max-w-message text-text-2">{missing}</p>}
      <ColumnsTable
        label={t('columns.label')}
        heads={[t('columns.column'), t('columns.type'), t('columns.description')]}
        columns={read.columns}
        padded
      />
    </div>
  )
}

export function LineageTab(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const may = useMay()
  if (view.layer !== 'bronze' && !may.proposeTreatment) {
    return <Empty>{t('table.lineageOfAdmins')}</Empty>
  }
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

/** What a Bronze tab shows while its table's list has not come, or why it did not. */
function Listing(props: { unread: (() => void) | null }) {
  const { t } = useTranslation('copies')
  if (props.unread === null) return <Skeleton className="h-24 w-full" />
  return <ReadFailure text={t('catalogFailed')} onRetry={props.unread} />
}

export function RunsTab(props: {
  companyId: CompanyId
  view: TableView
  unread: (() => void) | null
}) {
  const { companyId, view } = props
  const { t } = useTranslation('copies')
  const may = useMay()
  if (view.layer === 'bronze') {
    if (view.bronze === null) return <Listing unread={props.unread} />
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
  if (!may.proposeTreatment) return <Empty>{t('table.runsOfAdmins')}</Empty>
  return <TreatedTableRuns companyId={companyId} layer={view.layer} name={view.name} />
}

export function QualityTab(props: {
  companyId: CompanyId
  view: TableView
  unread: (() => void) | null
}) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const may = useMay()
  if (view.layer === 'bronze') {
    if (view.bronze === null) return <Listing unread={props.unread} />
    return (
      <div className="flex flex-col gap-xl">
        <DayStrip companyId={companyId} table={view.bronze} />
        <Empty>{t('table.qualityBronze')}</Empty>
      </div>
    )
  }
  if (!may.proposeTreatment) return <Empty>{t('table.qualityOfAdmins')}</Empty>
  return (
    <div className="flex flex-col gap-xl">
      <TreatedDayStrip companyId={companyId} layer={view.layer} name={view.name} />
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
  const hidden = view.layer === 'bronze' ? 'table.whoReadsNone' : 'table.accessOfAdmins'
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
      {!may.manageDataGrants && <Empty>{t(hidden)}</Empty>}
      {may.manageDataGrants && place === null && <Skeleton className="h-24 w-full" />}
      {may.manageDataGrants && place !== null && (
        <Suspense fallback={<Skeleton className="h-24 w-full" />}>
          <WhoReadsHere companyId={companyId} place={place} />
        </Suspense>
      )}
    </div>
  )
}

/** Keeps the column count apart from its tab's name; the trigger's gap draws the room. */
const APART = ' '

/** A tab's name with the chip the capture puts on Execuções and Qualidade of a failed table. */
function Signalled(props: { label: string; failed: boolean }) {
  const { t } = useTranslation('copies')
  return (
    <>
      {props.label}
      {/* The trigger's gap draws the space; this one keeps it in the tab's name. */}
      {props.failed && ' '}
      {props.failed && <Badge>{t('table.tabs.fell')}</Badge>}
    </>
  )
}

export function useTabLabels(companyId: CompanyId, view: TableView): Record<TableTab, ReactNode> {
  const { t } = useTranslation('copies')
  const columns = useColumns(companyId, view)
  return {
    rows: t('table.tabs.rows'),
    columns: (
      <>
        {t('table.tabs.columns')}
        {columns.kind === 'KNOWN' && APART}
        {columns.kind === 'KNOWN' && <Badge tone="count">{count(columns.columns.length)}</Badge>}
      </>
    ),
    lineage: t('table.tabs.lineage'),
    runs: <Signalled label={t('table.tabs.runs')} failed={view.failed} />,
    quality: <Signalled label={t('table.tabs.quality')} failed={view.failed} />,
    access: t('table.tabs.access'),
  }
}

import type { CompanyId, CompanyNickname, DataRun, LakeTableSummary } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { PlusIcon } from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Button, buttonVariants } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { FramedTable, TableBody, TableCell, TableRow } from '../../../components/ui/table.tsx'
import { cn } from '../../../platform/cn.ts'
import { count } from '../../../platform/dates.ts'
import { textOf } from '../../../platform/i18n.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { intervalText } from '../../connectors/utils/lake-run-sentences.ts'
import { dataRunsQuery } from '../../runs/api/queries.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import type { ListedSource } from '../api/sources.ts'
import { useSources } from '../api/sources.ts'
import { isFallen, sourceStateText } from '../utils/source-state.ts'
import { SourceReconnect } from './source-reconnect.tsx'

const companyRoute = getRouteApi('/_app/$company')

/** The rows today's copies of a connection wrote. */
function writtenToday(runs: readonly DataRun[], connectionId: string): number {
  return runs.reduce(
    (sum, run) =>
      run.kind === 'copy' && run.connection.id === connectionId && run.run.outcome === 'COMPLETE'
        ? sum + run.run.written
        : sum,
    0,
  )
}

function SourceRow(props: {
  companyId: CompanyId
  company: CompanyNickname
  source: ListedSource
  written: number | undefined
  interval: LakeTableSummary['interval'] | undefined
}) {
  const { t } = useTranslation('copies')
  const { source } = props
  const { connection, entry } = source
  const tables = source.tables?.length
  const { interval } = props
  return (
    <TableRow className="relative">
      <TableCell className="whitespace-normal">
        <span className="flex items-center gap-md">
          <ConnectorLogo entry={entry} small />
          <span className="flex min-w-0 flex-col">
            <Link
              from="/$company"
              to="/$company/data/sources/$connection"
              params={{ company: props.company, connection: connection.slug ?? connection.id }}
              className="after:absolute after:inset-0"
            >
              {connection.name}
            </Link>
            <span className="text-label text-text-2">{textOf(entry.summary)}</span>
          </span>
        </span>
      </TableCell>
      <TableCell className="whitespace-normal">
        <span className="relative z-10 flex flex-col items-start gap-xs">
          <span className={cn('text-label', isFallen(source) && 'text-danger-text')}>
            {sourceStateText(source)}
          </span>
          <SourceReconnect companyId={props.companyId} source={source} />
        </span>
      </TableCell>
      <TableCell className="max-md:hidden">
        {tables === undefined ? null : t('sources.tables', { count: tables })}
      </TableCell>
      <TableCell className="max-md:hidden">
        {interval === undefined ? null : intervalText(interval)}
      </TableCell>
      <TableCell className="text-right max-md:hidden">
        {props.written === undefined
          ? null
          : t('sources.rows', { count: props.written, rows: count(props.written) })}
      </TableCell>
    </TableRow>
  )
}

/** Fontes: each connected system the lake can copy, how its last copy went and what it wrote today. */
export function Sources({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation(['copies', 'connectors'])
  const { company } = companyRoute.useParams()
  const linkRefused = useId()
  const { listed, copied, sources } = useSources(companyId)
  const mayLink = listed.data?.mayManage
  const day = useQuery(dataRunsQuery(companyId))
  // The catalog carries no interval; this column alone reads it, and follows no run.
  const intervals = useQuery({ ...lakeTablesListQuery(companyId), refetchInterval: false })
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader
        title={t('sources.title')}
        description={<p className="max-w-message text-text-2">{t('sources.intro')}</p>}
        actions={
          mayLink === false ? (
            <Button disabled aria-describedby={linkRefused}>
              <PlusIcon aria-hidden="true" />
              {t('sources.link')}
            </Button>
          ) : (
            <Link
              from="/$company"
              to="/$company/integrations"
              params={{ company }}
              className={buttonVariants()}
            >
              <PlusIcon aria-hidden="true" />
              {t('sources.link')}
            </Link>
          )
        }
      />
      {mayLink === false && (
        <p id={linkRefused} className="text-text-2">
          {t('connectors:integrations.memberOnly')}
        </p>
      )}
      {listed.isPending && <Skeleton className="h-40 w-full" />}
      {listed.isError && (
        <ReadFailure text={t('sources.failed')} onRetry={() => void listed.refetch()} />
      )}
      {copied.isError && (
        <ReadFailure text={t('sources.failed')} onRetry={() => void copied.refetch()} />
      )}
      {listed.isSuccess && copied.isSuccess && sources.length === 0 && (
        <Empty>{t('sources.none')}</Empty>
      )}
      {sources.length > 0 && (
        <FramedTable
          aria-label={t('sources.title')}
          columns={[
            { name: t('sources.columns.system') },
            { name: t('sources.columns.state'), width: 'w-40 lg:w-56' },
            { name: t('sources.columns.tables'), leavesOnPhone: true, width: 'lg:w-28' },
            { name: t('sources.columns.interval'), leavesOnPhone: true, width: 'lg:w-52' },
            { name: t('sources.columns.today'), leavesOnPhone: true, width: 'lg:w-32' },
          ]}
          showHeader
        >
          <TableBody>
            {sources.map((source) => (
              <SourceRow
                key={source.connection.id}
                companyId={companyId}
                company={company}
                source={source}
                written={day.data && writtenToday(day.data.runs, source.connection.id)}
                interval={
                  intervals.data?.find((table) => table.connection.id === source.connection.id)
                    ?.interval
                }
              />
            ))}
          </TableBody>
        </FramedTable>
      )}
    </div>
  )
}

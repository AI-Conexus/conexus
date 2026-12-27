import type { CompanyId, DataRun } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ListPage } from '../../../components/object-page.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Button } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { ConnectorsCatalog } from '../../connectors/components/connectors-catalog.tsx'
import { standingOf } from '../../connectors/utils/connection-standing.ts'
import { dataRunsQuery } from '../../runs/api/queries.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import type { ListedSource } from '../api/sources.ts'
import { useLastCopies, useSources } from '../api/sources.ts'
import { SourceCard } from './source-card.tsx'
import { SourceHealth } from './source-health.tsx'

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

/**
 * Every connection, to everyone, those the lake copies first: a system the copy cannot read is a
 * source too. Who reads none of a connection's tables gets its card with no fact of its copy.
 */
function LinkedSources({ companyId, onLink }: { companyId: CompanyId; onLink: () => void }) {
  const { t } = useTranslation(['copies', 'connectors'])
  const linkRefused = useId()
  const { listed, copied, sources } = useSources(companyId)
  const mayLink = listed.data?.mayManage
  const day = useQuery(dataRunsQuery(companyId))
  // The catalog carries no interval; this line alone reads it, and follows no run.
  const intervals = useQuery({ ...lakeTablesListQuery(companyId), refetchInterval: false })
  const others: ListedSource[] = (listed.data?.connections ?? []).flatMap((connection) => {
    const entry = listed.data?.connectors.find((one) => one.id === connection.connector)
    if (entry === undefined || sources.some((one) => one.connection.id === connection.id)) return []
    return [{ connection, entry, tables: undefined, lastRun: undefined }]
  })
  const every = [...sources, ...others]
  if (listed.data?.connections.length === 0) {
    return <ConnectorsCatalog companyId={companyId} lastCopies={new Map()} />
  }
  const broken = every.find(
    ({ connection, lastRun }) => standingOf(connection, lastRun).kind === 'REFUSED',
  )
  return (
    <div className="flex flex-col gap-md">
      {listed.isPending && <Skeleton className="h-40 w-full" />}
      {listed.isError && (
        <ReadFailure text={t('sources.failed')} onRetry={() => void listed.refetch()} />
      )}
      {copied.isError && (
        <ReadFailure text={t('sources.failed')} onRetry={() => void copied.refetch()} />
      )}
      {broken && <SourceHealth companyId={companyId} source={broken} />}
      {every.length > 0 && (
        <ul aria-label={t('sources.title')} className="grid gap-md md:grid-cols-2 lg:grid-cols-3">
          {every.map((source) => (
            <li key={source.connection.id} className="flex">
              <SourceCard
                companyId={companyId}
                source={source}
                written={
                  source.tables && day.data
                    ? writtenToday(day.data.runs, source.connection.id)
                    : undefined
                }
                interval={
                  intervals.data?.find((table) => table.connection.id === source.connection.id)
                    ?.interval
                }
              />
            </li>
          ))}
        </ul>
      )}
      {mayLink === false ? (
        <div className="flex flex-col items-start gap-xs">
          <Button variant="ghost" disabled aria-describedby={linkRefused}>
            {t('sources.linkOther')}
          </Button>
          <p id={linkRefused} className="text-text-2">
            {t('connectors:integrations.memberOnly')}
          </p>
        </div>
      ) : (
        <Button variant="ghost" className="self-start" onClick={onLink}>
          {t('sources.linkOther')}
        </Button>
      )}
    </div>
  )
}

/** The catalog, saying of each linked system what its last copy did. */
function LinkedCatalog({ companyId }: { companyId: CompanyId }) {
  return <ConnectorsCatalog companyId={companyId} lastCopies={useLastCopies(companyId)} />
}

export type SourcesView = 'linked' | 'connectors'

/** Fontes: the systems linked to the company, and the ones it can link. */
export function Sources(props: {
  companyId: CompanyId
  view: SourcesView
  onView: (view: SourcesView) => void
}) {
  const { t } = useTranslation('copies')
  const { companyId } = props
  return (
    <ListPage
      header={{
        title: t('sources.title'),
        description: <p className="max-w-message text-text-2">{t('sources.intro')}</p>,
      }}
    >
      <Tabs value={props.view} onValueChange={(view: SourcesView) => props.onView(view)}>
        <TabsList>
          <TabsTrigger value="linked">{t('sources.views.linked')}</TabsTrigger>
          <TabsTrigger value="connectors">{t('sources.views.connectors')}</TabsTrigger>
        </TabsList>
        <TabsContent value="linked" className="mt-md">
          <LinkedSources companyId={companyId} onLink={() => props.onView('connectors')} />
        </TabsContent>
        <TabsContent value="connectors" className="mt-md">
          <LinkedCatalog companyId={companyId} />
        </TabsContent>
      </Tabs>
    </ListPage>
  )
}

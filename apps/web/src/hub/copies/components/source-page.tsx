import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ChevronRightIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ObjectPath } from '../../../components/object-page.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, RouteReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { cn } from '../../../platform/cn.ts'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { textOf } from '../../../platform/i18n.ts'
import { useLakeCopyRuns, useLakeTables } from '../../connectors/api/lake-queries.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { useFollowedConnection } from '../../connectors/components/database-connection.tsx'
import { DiscoveryState } from '../../connectors/components/database-panel.tsx'
import { LakeCopyRuns } from '../../connectors/components/lake-copy-runs.tsx'
import { LakeTables } from '../../connectors/components/lake-tables.tsx'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import type { Source } from '../api/sources.ts'
import { summaryOfLake } from '../api/sources.ts'
import { isFallen, sourceStateText } from '../utils/source-state.ts'
import { SourceDay } from './source-day.tsx'
import { SourceFacts } from './source-facts.tsx'
import { SourceFailure } from './source-failure.tsx'

const companyRoute = getRouteApi('/_app/$company')

function BackLink() {
  const { t } = useTranslation('copies')
  return (
    <Link
      from="/$company"
      to="/$company/data/sources"
      className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} w-fit`}
    >
      {t('sources.title')}
    </Link>
  )
}

/** The page's `errorComponent`: a connection gone or not readable says so and leads back to Fontes. */
export function SourceReadFailure(props: { error: unknown; reset: () => void }) {
  if (props.error instanceof HubFailure && props.error.code === 'CONNECTION_NOT_FOUND') {
    return (
      <div className="flex flex-col items-start gap-md">
        <Alert tone="danger">{sentenceOf(props.error)}</Alert>
        <BackLink />
      </div>
    )
  }
  return <RouteReadFailure error={props.error} reset={props.reset} />
}

/**
 * One source: its state, the strip of a fall with its remedy, its day, its tables and its copies, and beside them
 * the facts of it. `readers` is who read its data, given only to who may know it (security S49).
 */
export function SourcePage(props: {
  companyId: CompanyId
  connectionId: ConnectionId
  readers: ReactNode
}) {
  const { t } = useTranslation('copies')
  const { company } = companyRoute.useParams()
  const { companyId, connectionId } = props
  const { connectors } = useSuspenseQuery(connectionsQuery(companyId)).data
  const { connection, left } = useFollowedConnection(companyId, connectionId)
  const lake = useLakeTables(companyId, connectionId)
  const runs = useLakeCopyRuns(companyId, connectionId)
  const entry = connectors.find((one) => one.id === connection.connector)
  if (left !== null) {
    return (
      <div className="flex flex-col items-start gap-md">
        <Alert tone="danger">{sentenceOf(left)}</Alert>
        <BackLink />
      </div>
    )
  }
  if (entry === undefined || entry.lakeUnavailable !== null) {
    return (
      <div className="flex flex-col items-start gap-md">
        <Empty>{t('sources.notCopied')}</Empty>
        <BackLink />
      </div>
    )
  }
  const source: Source = { connection, entry, lastRun: lake.data && summaryOfLake(lake.data) }
  const copied = lake.data?.tables.filter((table) => table.copy.kind === 'MARKED').length
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <ObjectPath
        links={[
          <Link key="sources" from="/$company" to="/$company/data/sources">
            {t('sources.title')}
          </Link>,
        ]}
        here={connection.name}
      />
      <div className="flex items-start gap-lg">
        <ConnectorLogo entry={entry} large />
        <PageHeader
          beside
          className="flex-1"
          title={connection.name}
          description={
            <p className="flex flex-wrap gap-x-md gap-y-xs text-text-2">
              <span className={cn(isFallen(source) && 'text-danger-text')}>
                {sourceStateText(source)}
              </span>
              <span>{textOf(entry.summary)}</span>
            </p>
          }
          actions={
            <Link
              from="/$company"
              to="/$company/integrations/$connection"
              params={{ company, connection: connection.slug ?? connection.id }}
              className={buttonVariants({ variant: 'ghost' })}
            >
              {t('sources.openIntegrations')}
              <ChevronRightIcon aria-hidden="true" />
            </Link>
          }
        />
      </div>
      <SourceFailure companyId={companyId} source={source} lake={lake.data} />
      <div className="flex flex-col gap-xl lg:flex-row lg:items-start">
        <Tabs defaultValue="day" className="min-w-0 flex-1">
          <TabsList>
            <TabsTrigger value="day">{t('sources.tabs.day')}</TabsTrigger>
            <TabsTrigger value="tables">
              {copied === undefined
                ? t('sources.tabs.tables')
                : t('sources.tabs.tablesCount', { count: copied })}
            </TabsTrigger>
            <TabsTrigger value="runs">
              {runs.data === undefined
                ? t('sources.tabs.runs')
                : t('sources.tabs.runsCount', { count: runs.data.length })}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="day" className="mt-sm">
            <SourceDay
              companyId={companyId}
              connectionId={connectionId}
              entry={entry}
              tables={lake.data?.tables ?? []}
            />
          </TabsContent>
          {/* Kept mounted: marks chosen and not saved yet stay while the person looks elsewhere. */}
          <TabsContent value="tables" keepMounted className="mt-sm">
            {connection.database !== null && (
              <DiscoveryState connection={connection} system={entry.name} error={null} />
            )}
            <LakeTables companyId={companyId} connection={connection} entry={entry} read={lake} />
          </TabsContent>
          <TabsContent value="runs" className="mt-sm">
            <LakeCopyRuns
              companyId={companyId}
              connectionId={connectionId}
              system={entry.name}
              weekly={(lake.data?.nextFull ?? null) !== null}
            />
          </TabsContent>
        </Tabs>
        <SourceFacts
          connection={connection}
          lake={lake.data}
          readers={props.readers}
          className="lg:w-80 lg:shrink-0"
        />
      </div>
    </div>
  )
}

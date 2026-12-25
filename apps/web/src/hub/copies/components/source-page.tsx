import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, RouteReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../../components/ui/tabs.tsx'
import { cn } from '../../../platform/cn.ts'
import { HubFailure, sentenceOf } from '../../../platform/hub.ts'
import { textOf } from '../../../platform/i18n.ts'
import { useLakeTables } from '../../connectors/api/lake-queries.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { useFollowedConnection } from '../../connectors/components/database-connection.tsx'
import { DiscoveryState } from '../../connectors/components/database-panel.tsx'
import { LakeCopyRuns } from '../../connectors/components/lake-copy-runs.tsx'
import { LakeTables } from '../../connectors/components/lake-tables.tsx'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { linkedText } from '../../connectors/utils/connection-sentences.ts'
import { intervalText } from '../../connectors/utils/lake-run-sentences.ts'
import type { Source } from '../api/sources.ts'
import { summaryOfLake } from '../api/sources.ts'
import { isFallen, sourceStateText } from '../utils/source-state.ts'
import { SourceReconnect } from './source-reconnect.tsx'

const companyRoute = getRouteApi('/_app/$company')

function BackLink() {
  const { t } = useTranslation('copies')
  return (
    <Link
      from="/$company"
      to="/$company/data/sources"
      className="w-fit text-text-2 underline underline-offset-2"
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

/** One source: its state and interval, Religar when it fell, its tables and its last copies. */
export function SourcePage(props: { companyId: CompanyId; connectionId: ConnectionId }) {
  const { t } = useTranslation('copies')
  const { company } = companyRoute.useParams()
  const { companyId, connectionId } = props
  const { connectors } = useSuspenseQuery(connectionsQuery(companyId)).data
  const { connection, left } = useFollowedConnection(companyId, connectionId)
  const lake = useLakeTables(companyId, connectionId)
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
  const interval = lake.data?.interval ? intervalText(lake.data.interval) : null
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <BackLink />
      <div className="flex items-start gap-lg">
        <ConnectorLogo entry={entry} large />
        <PageHeader
          className="flex-1"
          title={connection.name}
          description={
            <p className="flex flex-wrap gap-x-md gap-y-xs text-text-2">
              <span className={cn(isFallen(source) && 'text-danger-text')}>
                {sourceStateText(source)}
              </span>
              {interval !== null && <span>{interval}</span>}
              <span>{textOf(entry.summary)}</span>
              <span>{linkedText(connection)}</span>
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
            </Link>
          }
        />
      </div>
      <SourceReconnect companyId={companyId} source={source} />
      <Tabs defaultValue="tables" className="gap-0">
        <TabsList>
          <TabsTrigger value="tables">{t('sources.tabs.tables')}</TabsTrigger>
          <TabsTrigger value="runs">{t('sources.tabs.runs')}</TabsTrigger>
        </TabsList>
        <TabsContent value="tables" className="pt-lg">
          {connection.database !== null && (
            <DiscoveryState connection={connection} system={entry.name} error={null} />
          )}
          <LakeTables companyId={companyId} connection={connection} entry={entry} read={lake} />
        </TabsContent>
        <TabsContent value="runs" className="pt-lg">
          <LakeCopyRuns
            companyId={companyId}
            connectionId={connectionId}
            system={entry.name}
            weekly={(lake.data?.nextFull ?? null) !== null}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

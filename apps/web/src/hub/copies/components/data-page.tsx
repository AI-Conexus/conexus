import type { CompanyId, LakeLayer } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Trans, useTranslation } from 'react-i18next'
import { SectionTitle } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { connectorName, stateBadge } from '../../connectors/utils/connection-sentences.ts'
import { runningForText } from '../../connectors/utils/lake-sentences.ts'
import { BusinessLayer } from '../../treatment/components/business-layer.tsx'
import { TreatedLayer } from '../../treatment/components/treated-layer.tsx'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { lakeGroupText } from '../utils/copied-table-sentences.ts'
import { connectionsOfData } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { DataLayer, LAKE_LAYER_OF } from '../utils/search.ts'
import { AppsLayer } from './apps-layer.tsx'
import { LakeList } from './lake-list.tsx'

function NoSystem({ companyId }: { companyId: CompanyId }) {
  return (
    <div className="flex flex-col items-start gap-sm">
      <p className="font-medium">{i18n.t('copies:noSystem')}</p>
      <Empty>{i18n.t('copies:noSystemHint')}</Empty>
      <Link
        to="/companies/$companyId/integrations"
        params={{ companyId }}
        className="text-text-2 underline underline-offset-2"
      >
        {i18n.t('copies:linkSystem')}
      </Link>
    </div>
  )
}

function NoTableOfRole() {
  return <p className="font-medium">{i18n.t('copies:noTableOfRole')}</p>
}

/** The **Bronze** layer: the lake tables the person reads, by the connection that copies them. */
function SystemsLayer({ companyId }: { companyId: CompanyId }) {
  const connections = useQuery(connectionsQuery(companyId))
  const lake = useQuery(lakeTablesListQuery(companyId))
  const { manageCopies } = useMay()
  if (connections.isPending || lake.isPending) return <Skeleton className="h-24 w-full" />
  if (connections.isError || lake.isError) {
    const failed = connections.isError ? connections : lake
    return (
      <ReadFailure text={i18n.t('copies:catalogFailed')} onRetry={() => void failed.refetch()} />
    )
  }
  const { connectors } = connections.data
  const groups = connectionsOfData(
    connections.data.connections,
    connectors,
    lake.data,
    manageCopies,
  )
  if (groups.length === 0) {
    return manageCopies ? <NoSystem companyId={companyId} /> : <NoTableOfRole />
  }
  return (
    <div className="flex flex-col gap-lg">
      {groups.map((connection) => {
        const entry = connectors.find((one) => one.id === connection.connector)
        const system = connectorName(connectors, connection.connector)
        const tables = lake.data.filter((table) => table.connection.id === connection.id)
        const badge =
          connection.state === 'ACTIVE'
            ? null
            : stateBadge(connection, entry?.auth ?? 'client_credentials')
        const state = badge?.text ?? null
        const open = tables.find((table) => table.lastRun?.outcome === 'RUNNING')?.lastRun
        const running = open ? runningForText(open.startedAt, lake.dataUpdatedAt) : null
        const title = lakeGroupText(connection.name, tables.length, state, running)
        return (
          <section key={connection.id} className="flex flex-col gap-sm">
            <span className="flex items-center gap-sm font-medium">
              {entry !== undefined && <ConnectorLogo entry={entry} small />}
              {title}
            </span>
            <LakeList
              companyId={companyId}
              tables={tables}
              system={system}
              name={connection.name}
            />
          </section>
        )
      })}
    </div>
  )
}

/** What the open layer holds, and the name a person writes for it in SQL. */
function LayerHeading({ layer }: { layer: LakeLayer }) {
  const { t } = useTranslation('common')
  return (
    <div className="flex flex-col gap-xs">
      <SectionTitle>{layerName(layer)}</SectionTitle>
      <p className="max-w-message text-text-2">{t(`layers.${layer}.lead`)}</p>
      <p className="text-text-2">
        <Trans
          t={t}
          i18nKey="layers.inSql"
          values={{ area: layer }}
          components={{ fact: <code className="font-mono text-fact" /> }}
        />
      </p>
    </div>
  )
}

export function DataPage(props: { companyId: CompanyId; layer: DataLayer }) {
  const { companyId } = props
  const may = useMay()
  const { t } = useTranslation('explorer')
  const layer =
    props.layer === DataLayer.enum.apps && !may.viewAppData ? DataLayer.enum.raw : props.layer
  const lake = LAKE_LAYER_OF[layer]
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader
        title={i18n.t('copies:title')}
        description={<p className="max-w-message text-text-2">{i18n.t('copies:intro')}</p>}
        actions={
          <Link
            to="/companies/$companyId/data/explorer"
            params={{ companyId }}
            className={buttonVariants()}
          >
            {t('title')}
          </Link>
        }
      />
      {lake !== null && <LayerHeading layer={lake} />}
      {layer === DataLayer.enum.raw && <SystemsLayer companyId={companyId} />}
      {layer === DataLayer.enum.treated &&
        (may.proposeTreatment ? <TreatedLayer companyId={companyId} /> : <NoTableOfRole />)}
      {layer === DataLayer.enum.business &&
        (may.proposeTreatment ? <BusinessLayer companyId={companyId} /> : <NoTableOfRole />)}
      {layer === DataLayer.enum.apps && <AppsLayer companyId={companyId} />}
    </div>
  )
}

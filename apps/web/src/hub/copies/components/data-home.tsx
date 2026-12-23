import type {
  CompanyId,
  CompanyNickname,
  Connection,
  LakeTableSummary,
  TreatedTable,
} from '@conexus/hub-api'
import type { UseQueryResult } from '@tanstack/react-query'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { freshnessText, systemsCurrent } from '../../../platform/freshness.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { RunsToday } from '../../runs/components/home-lines.tsx'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { proposalLine } from '../../treatment/utils/run-sentences.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { noSystemLinked } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { NoSystem } from './catalog-notices.tsx'
import type { LakeRead, TreatedRead } from './data-home-cards.tsx'
import { AppsCard, BronzeCard, TreatedCard } from './data-home-cards.tsx'

const companyRoute = getRouteApi('/_app/$company')
type GoldModel = Extract<TreatedTable, { layer: 'gold' }>
type ConnectionsRead = UseQueryResult<
  Awaited<ReturnType<ReturnType<typeof connectionsQuery>['queryFn']>>
>

function Proposal(props: { company: CompanyNickname; model: GoldModel }) {
  const { model, company } = props
  if (model.proposal === null) return null
  return (
    <Link
      from="/$company"
      to="/$company/data/treatments/$name"
      params={{ company, name: model.name }}
      className="flex min-h-row items-center justify-between gap-md rounded-control px-sm hover:bg-surface-3"
    >
      <span className="flex min-w-0 flex-col">
        <span className="font-mono text-fact">{sqlNameOf('gold', model.name)}</span>
        <span className="text-label text-text-2">
          {i18n.t('copies:overview.proposal', {
            version: proposalLine(model.proposal.number),
            name: model.proposal.proposedBy,
          })}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-sm text-label text-text-2">
        <Badge tone="warning">{i18n.t('copies:overview.awaitsApproval')}</Badge>
        {i18n.t('copies:overview.openProposal')}
      </span>
    </Link>
  )
}

export function Attention(props: {
  company: CompanyNickname
  proposals: readonly GoldModel[]
  failures: readonly LakeTableSummary[]
  connections: readonly Connection[]
}) {
  const { t } = useTranslation('copies')
  if (props.proposals.length === 0 && props.failures.length === 0) return null
  return (
    <section className="flex min-w-0 flex-col gap-sm" aria-labelledby="data-attention">
      <h2 id="data-attention" className="text-label font-semibold">
        {t('overview.needsYou')}
      </h2>
      <div className="flex min-w-0 flex-col rounded-card bg-raised shadow-1">
        {props.proposals.map((model) => (
          <Proposal key={model.id} company={props.company} model={model} />
        ))}
        {props.failures.map((table) => {
          const connection = props.connections.find((one) => one.id === table.connection.id)
          return (
            <div
              key={table.id}
              className="flex min-h-row items-center justify-between gap-md rounded-control px-sm hover:bg-surface-3"
            >
              <Link
                from="/$company"
                to="/$company/data/$layer/$table"
                params={{ company: props.company, layer: 'bronze', table: table.name }}
                className="flex min-w-0 flex-1 flex-col py-sm"
              >
                <span className="font-mono text-fact">{sqlNameOf('bronze', table.name)}</span>
                <span className="text-label text-text-2">
                  {freshnessText({ kind: 'bronze', lastRun: table.lastRun })}
                </span>
              </Link>
              {connection !== undefined && (
                <Link
                  from="/$company"
                  to="/$company/integrations/$connection"
                  params={{ company: props.company, connection: connection.slug ?? connection.id }}
                  className="shrink-0 text-label text-text-2 underline underline-offset-2"
                >
                  {t('overview.reconnect')}
                </Link>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}

function Systems(props: { company: CompanyNickname; data: ConnectionsRead; lake: LakeRead }) {
  const { t } = useTranslation('copies')
  if (props.data.isPending || props.lake.isPending) return <Skeleton className="h-12 w-full" />
  if (props.data.isError) {
    return (
      <ReadFailure
        text={i18n.t('copies:overview.connectionsFailed')}
        onRetry={() => void props.data.refetch()}
      />
    )
  }
  if (props.lake.isError) {
    return <ReadFailure text={t('catalogFailed')} onRetry={() => void props.lake.refetch()} />
  }
  return (
    <Link
      from="/$company"
      to="/$company/integrations"
      params={{ company: props.company }}
      className="flex min-h-row items-center justify-between gap-md rounded-object bg-raised px-md py-sm shadow-1 hover:shadow-2"
    >
      <span className="text-label">
        {t('overview.systems', {
          count: props.data.data.connections.length,
          current: systemsCurrent(props.lake.data),
        })}
      </span>
      <span className="text-label text-text-2">{t('overview.integrations')}</span>
    </Link>
  )
}

function OverviewLayers(props: {
  company: CompanyNickname
  lake: LakeRead
  treated: TreatedRead
  noReadableTables: boolean
  noSystem: boolean
  appCompanyId?: CompanyId
}) {
  const { t } = useTranslation('copies')
  if (props.noReadableTables) return <p className="font-medium">{t('noTableOfRole')}</p>
  if (props.noSystem) return <NoSystem />
  return (
    <section className="flex min-w-0 flex-col gap-sm" aria-labelledby="data-layers">
      <div className="flex items-center justify-between gap-md">
        <h2 id="data-layers" className="text-label font-semibold">
          {t('overview.layers')}
        </h2>
        <Link
          from="/$company"
          to="/$company/data/catalog"
          params={{ company: props.company }}
          className="text-label text-text-2 underline underline-offset-2"
        >
          {t('overview.openCatalog')}
        </Link>
      </div>
      <div
        className={
          props.appCompanyId === undefined
            ? 'grid min-w-0 grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-3'
            : 'grid min-w-0 grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-4'
        }
      >
        <BronzeCard company={props.company} lake={props.lake} />
        <TreatedCard company={props.company} layer="silver" treated={props.treated} />
        <TreatedCard company={props.company} layer="gold" treated={props.treated} />
        {props.appCompanyId !== undefined && (
          <AppsCard company={props.company} companyId={props.appCompanyId} />
        )}
      </div>
    </section>
  )
}

export function DataHome({ companyId }: { companyId: CompanyId }) {
  const may = useMay()
  const { company } = companyRoute.useParams()
  const companyName = companyRoute.useRouteContext().company.name
  const { t } = useTranslation('copies')
  const lake = useQuery(lakeTablesListQuery(companyId))
  const reads = useTreatedTables(companyId, may.proposeTreatment)
  const treated: TreatedRead = may.proposeTreatment ? reads : null
  const connections = useQuery(connectionsQuery(companyId))
  const tables = lake.data ?? []
  const treatedTables = treated?.data?.tables ?? []
  const goldTables = treatedTables.filter((table): table is GoldModel => table.layer === 'gold')
  const treatedRead = treated === null || treated.isSuccess
  const nothing = lake.isSuccess && treatedRead && tables.length + treatedTables.length === 0
  const noReadableTables = nothing && !may.manageCopies
  const noSystem = nothing && may.manageCopies && noSystemLinked(connections.data)
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      <PageHeader
        title={t('overview.title')}
        description={
          <p className="max-w-message text-text-2">
            {t('overview.intro', { company: companyName })}
          </p>
        }
      />
      <OverviewLayers
        company={company}
        lake={lake}
        treated={treated}
        noReadableTables={noReadableTables}
        noSystem={noSystem}
        appCompanyId={may.viewAppData ? companyId : undefined}
      />
      <Attention
        company={company}
        proposals={goldTables.filter((model) => model.proposal !== null)}
        failures={tables.filter((table) => table.lastRun?.outcome === 'ERROR')}
        connections={connections.data?.connections ?? []}
      />
      {!noSystem && !noReadableTables && (
        <div className="flex min-w-0 flex-col gap-sm">
          <Systems company={company} data={connections} lake={lake} />
          <RunsToday companyId={companyId} company={company} />
        </div>
      )}
    </div>
  )
}

import type {
  CompanyId,
  CompanyNickname,
  Connection,
  LakeTableSummary,
  TreatedTable,
} from '@conexus/hub-api'
import type { UseQueryResult } from '@tanstack/react-query'
import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { appTablesQuery } from '../../apps/api/queries.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { projectsPagedQuery } from '../../projects/api/queries.ts'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { proposalLine } from '../../treatment/utils/run-sentences.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { freshnessText } from '../utils/freshness.ts'
import { useMay } from '../utils/member.ts'
import type { AppRead, ProjectsRead } from './data-home-apps.tsx'
import { AppsCard, hasApp } from './data-home-apps.tsx'
import type { LakeRead, TreatedRead } from './data-home-cards.tsx'
import { BronzeCard, TreatedCard } from './data-home-cards.tsx'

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
      to="/$company/data/$layer/$table"
      params={{ company, layer: 'gold', table: model.name }}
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
      <span className="shrink-0 text-label text-text-2">
        {i18n.t('copies:overview.openProposal')}
      </span>
    </Link>
  )
}

function Attention(props: {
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
              {connection === undefined ? (
                <span className="shrink-0 text-label text-text-2">{t('overview.openTable')}</span>
              ) : (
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

function Systems(props: {
  company: CompanyNickname
  data: ConnectionsRead
  tables: readonly LakeTableSummary[]
}) {
  const { t } = useTranslation('copies')
  if (props.data.isPending) return <Skeleton className="h-12 w-full" />
  if (props.data.isError) {
    return (
      <ReadFailure
        text={i18n.t('copies:overview.connectionsFailed')}
        onRetry={() => void props.data.refetch()}
      />
    )
  }
  const { connections } = props.data.data
  const now = Date.now()
  const current = new Set(
    props.tables
      .filter(
        (table) =>
          table.lastRun?.outcome === 'COMPLETE' &&
          now - Date.parse(table.lastRun.endedAt) < 86_400_000,
      )
      .map((table) => table.connection.id),
  ).size
  return (
    <Link
      from="/$company"
      to="/$company/integrations"
      params={{ company: props.company }}
      className="flex min-h-row items-center justify-between gap-md rounded-object bg-raised px-md py-sm shadow-1 hover:shadow-2"
    >
      <span className="text-label">
        {t('overview.systems', { count: connections.length, current })}
      </span>
      <span className="text-label text-text-2">{t('overview.integrations')}</span>
    </Link>
  )
}

function OverviewLayers(props: {
  company: CompanyNickname
  may: ReturnType<typeof useMay>
  lake: LakeRead
  treated: TreatedRead
  projects: ProjectsRead
  appReads: readonly AppRead[]
  noReadableTables: boolean
}) {
  const { t } = useTranslation('copies')
  if (props.noReadableTables) return <p className="font-medium">{t('noTableOfRole')}</p>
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
      <div className="grid min-w-0 grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-4">
        <BronzeCard company={props.company} lake={props.lake} />
        <TreatedCard company={props.company} layer="silver" treated={props.treated} />
        <TreatedCard company={props.company} layer="gold" treated={props.treated} />
        {props.may.viewAppData && (
          <AppsCard company={props.company} projects={props.projects} reads={props.appReads} />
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
  const treated = useTreatedTables(companyId)
  const connections = useQuery(connectionsQuery(companyId))
  const projects = useInfiniteQuery({
    ...projectsPagedQuery(companyId, undefined),
    enabled: may.viewAppData,
  })
  const withApp = (projects.data?.pages ?? []).flatMap((page) => page.projects).filter(hasApp)
  const appReads = useQueries({
    queries: withApp.map((project) => appTablesQuery(companyId, project.id)),
  })
  const tables = lake.data ?? []
  const treatedTables = treated.data?.tables ?? []
  const goldTables = treatedTables.filter((table): table is GoldModel => table.layer === 'gold')
  const noReadableTables =
    lake.isSuccess &&
    treated.isSuccess &&
    tables.length + treatedTables.length === 0 &&
    !may.manageCopies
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
        may={may}
        lake={lake}
        treated={treated}
        projects={projects}
        appReads={appReads}
        noReadableTables={noReadableTables}
      />
      <Attention
        company={company}
        proposals={goldTables.filter((model) => model.proposal !== null)}
        failures={tables.filter((table) => table.lastRun?.outcome === 'ERROR')}
        connections={connections.data?.connections ?? []}
      />
      <Systems company={company} data={connections} tables={tables} />
    </div>
  )
}

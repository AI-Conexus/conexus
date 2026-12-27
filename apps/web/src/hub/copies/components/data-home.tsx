import type {
  CompanyId,
  CompanyNickname,
  Connection,
  LakeCatalogTable,
  TreatedTable,
} from '@conexus/contracts'
import { LAKE_LAYERS } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link } from '@tanstack/react-router'
import { ChevronRightIcon, GitPullRequestArrowIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { OverviewPage } from '../../../components/object-page.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { buttonVariants, nameLink } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../platform/cn.ts'
import { whenOf } from '../../../platform/dates.ts'
import { systemsCurrent } from '../../../platform/freshness.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { standingOf, standingText } from '../../connectors/utils/connection-standing.ts'
import { RunsToday } from '../../runs/components/home-lines.tsx'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { proposalLine } from '../../treatment/utils/run-sentences.ts'
import type { Source } from '../api/sources.ts'
import { useSources } from '../api/sources.ts'
import { useLakeCatalog } from '../hooks/use-lake-catalog.ts'
import { noSystemLinked } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { isFallen } from '../utils/source-state.ts'
import { NoSystem } from './catalog-notices.tsx'
import type { LakeRead } from './data-home-cards.tsx'
import { AppsCard, LayerCountCard } from './data-home-cards.tsx'
import { RemedyLink } from './remedy-link.tsx'

const companyRoute = getRouteApi('/_app/$company')
type GoldModel = Extract<TreatedTable, { layer: 'gold' }>

function Proposal(props: { company: CompanyNickname; model: GoldModel }) {
  const { model, company } = props
  if (model.proposal === null) return null
  return (
    <Link
      from="/$company"
      to="/$company/data/treatments/$name"
      params={{ company, name: model.name }}
      className={cn(ROW, 'justify-between')}
    >
      <RowPlate>
        <GitPullRequestArrowIcon aria-hidden="true" />
      </RowPlate>
      <span className="flex min-w-0 flex-1 basis-32 flex-col">
        <span className="wrap-anywhere font-mono text-fact leading-5">
          {sqlNameOf('gold', model.name)}
        </span>
        <span className="text-label text-text-2">
          {i18n.t('copies:overview.proposal', {
            version: proposalLine(model.proposal.number),
            name: model.proposal.proposedBy,
          })}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-sm text-label text-text-2">
        <Badge tone="warning">{i18n.t('copies:overview.awaitsApproval')}</Badge>
        <span className="max-md:sr-only">{i18n.t('copies:overview.openProposal')}</span>
        <ChevronRightIcon aria-hidden="true" className="size-4" />
      </span>
    </Link>
  )
}

/** The icon plate that opens each row of "Precisa de você". */
function RowPlate({ children }: { children: ReactNode }) {
  return (
    <span className="grid size-6 shrink-0 place-items-center rounded-control bg-surface-3 text-text-2 [&_svg]:size-4">
      {children}
    </span>
  )
}

// The row wraps before its words are squeezed out, on a phone at 200% zoom (design V18).
const ROW = 'flex flex-wrap items-center gap-md px-md py-sm hover:bg-surface-3'

/** When the newest of a system's failed copies ended. */
function fellAt(failures: readonly LakeCatalogTable[]): string | undefined {
  return failures
    .flatMap(({ freshness }) => (freshness.kind === 'COPY' ? [freshness.run] : []))
    .flatMap((run) => (run.outcome === 'ERROR' ? [run.endedAt] : []))
    .toSorted()
    .at(-1)
}

/** The Visão geral's line for one system that fell, with its tables counted and one way back. */
function FailureRow(props: {
  company: CompanyNickname
  failures: readonly LakeCatalogTable[]
  /** Fontes' source of this system, when it says the system fell. */
  source: Source | undefined
  connections: readonly Connection[]
}) {
  const { t } = useTranslation('copies')
  const { failures, source } = props
  const system = failures[0]?.connection ?? source?.connection
  if (system === null || system === undefined) return null
  const connection = props.connections.find((one) => one.id === system.id)
  const endedAt = fellAt(failures)
  const standing = source && standingOf(source.connection, source.lastRun)
  // A refused login is said in the words the other screens use; a failed copy by its tables.
  const said =
    source && standing?.kind === 'REFUSED'
      ? standingText(standing, source.entry.auth)
      : endedAt && t('freshness.failed', whenOf(endedAt))
  return (
    <div className={ROW}>
      <RowPlate>
        <TriangleAlertIcon aria-hidden="true" className="text-danger-text" />
      </RowPlate>
      <Link
        from="/$company"
        to="/$company/data/sources/$connection"
        params={{ company: props.company, connection: connection?.slug ?? system.id }}
        className="flex min-w-0 flex-1 basis-32 flex-col"
      >
        <span className="flex flex-wrap items-baseline gap-x-sm">
          <span className="wrap-anywhere text-label font-medium">{system.name}</span>
          {said && <span className="text-label text-danger-text">{said}</span>}
        </span>
        {failures.length > 0 && (
          <span className="text-label text-text-2">
            {t('overview.sourceFell', { count: failures.length })}
          </span>
        )}
      </Link>
      {connection !== undefined && <RemedyLink company={props.company} connection={connection} />}
    </div>
  )
}

/** The Catálogo's notice for one system that fell: the sentence, its tables and the way back. */
function FailureBanner(props: {
  company: CompanyNickname
  failures: readonly LakeCatalogTable[]
  connections: readonly Connection[]
}) {
  const { t } = useTranslation('copies')
  const { failures } = props
  const system = failures[0]?.connection
  const connection = props.connections.find((one) => one.id === system?.id)
  const endedAt = fellAt(failures)
  return (
    <AlertBox>
      {/* The names take the whole width of a phone and Religar goes under them (card #2358, B4). */}
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-sm">
        <Alert tone="danger">
          {t('overview.systemFailed', {
            count: failures.length,
            system: system?.name,
            ...(endedAt === undefined ? { day: '', clock: '' } : whenOf(endedAt)),
          })}
        </Alert>
        <ul className="flex flex-wrap gap-x-lg gap-y-sm">
          {failures.map((table) => (
            <li key={table.name}>
              <Link
                from="/$company"
                to="/$company/data/$layer/$table"
                params={{ company: props.company, layer: 'bronze', table: table.name }}
                className={`${nameLink} wrap-anywhere font-mono text-fact`}
              >
                {sqlNameOf('bronze', table.name)}
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {connection !== undefined && <RemedyLink company={props.company} connection={connection} />}
    </AlertBox>
  )
}

/**
 * What waits for the person: the systems whose tables fell and the proposals waiting for the yes.
 * `rows` is the Visão geral's list and `banners` the Catálogo's, each with one per system.
 */
export function Attention(props: {
  company: CompanyNickname
  proposals: readonly GoldModel[]
  failures: readonly LakeCatalogTable[]
  connections: readonly Connection[]
  failuresAs: 'rows' | 'banners'
  /** The systems Fontes says fell, for the Visão geral: a refused one may have no failed table. */
  fallen?: readonly Source[]
  /** Set when the proposals could not be read, so that none shown is not none waiting. */
  onRetryProposals: (() => void) | undefined
  /** Set when the connections could not be read, so a missing Religar is said and not silent. */
  onRetryConnections: (() => void) | undefined
}) {
  const { t } = useTranslation('copies')
  const rows = props.failuresAs === 'rows'
  const systems = Map.groupBy(props.failures, (table) => table.connection?.id)
  const fallen = new Map(props.fallen?.map((source) => [source.connection.id, source]))
  for (const id of fallen.keys()) if (!systems.has(id)) systems.set(id, [])
  const nothing = props.proposals.length === 0 && systems.size === 0
  if (nothing && props.onRetryProposals === undefined) return null
  return (
    <div className="flex min-w-0 flex-col gap-md">
      <h2 id="data-attention" className="text-label font-semibold">
        {t('overview.needsYou')}
      </h2>
      <section className="flex min-w-0 flex-col gap-sm" aria-labelledby="data-attention">
        {!rows &&
          [...systems].map(([id, failures]) => (
            <FailureBanner
              key={id ?? 'none'}
              company={props.company}
              failures={failures}
              connections={props.connections}
            />
          ))}
        {props.onRetryProposals !== undefined && (
          <ReadFailure text={t('catalogFailed')} onRetry={props.onRetryProposals} />
        )}
        {props.onRetryConnections !== undefined && props.failures.length > 0 && (
          <ReadFailure text={t('overview.reconnectUnread')} onRetry={props.onRetryConnections} />
        )}
        {((rows && systems.size > 0) || props.proposals.length > 0) && (
          <div className="flex min-w-0 flex-col divide-y divide-line rounded-object border border-transparent bg-raised p-xs shadow-1">
            {rows &&
              [...systems].map(([id, failures]) => (
                <FailureRow
                  key={id ?? 'none'}
                  company={props.company}
                  failures={failures}
                  source={id === undefined ? undefined : fallen.get(id)}
                  connections={props.connections}
                />
              ))}
            {props.proposals.map((model) => (
              <Proposal key={model.id} company={props.company} model={model} />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

/** The systems line, counted as Fontes counts them: the same sources, and "em dia" among them. */
function Systems(props: {
  companyId: CompanyId
  company: CompanyNickname
  /** Set when the unread connections are already said above, with their "Tentar de novo". */
  unreadSaid: boolean
}) {
  const { t } = useTranslation('copies')
  const { listed, copied, sources } = useSources(props.companyId)
  if (listed.isPending || copied.isPending) return <Skeleton className="h-12 w-full" />
  if (listed.isError) {
    if (props.unreadSaid) return null
    return (
      <ReadFailure
        text={i18n.t('copies:overview.connectionsFailed')}
        onRetry={() => void listed.refetch()}
      />
    )
  }
  if (copied.isError) {
    return <ReadFailure text={t('catalogFailed')} onRetry={() => void copied.refetch()} />
  }
  return (
    <Link
      from="/$company"
      to="/$company/data/sources"
      params={{ company: props.company }}
      className="flex min-h-row flex-wrap items-center justify-between gap-md rounded-control px-md py-sm hover:bg-surface-3"
    >
      <span className="text-label">
        {t('overview.systems', {
          count: sources.length,
          current: systemsCurrent(
            sources.filter((source) => !isFallen(source)).flatMap((source) => source.tables ?? []),
          ),
        })}
      </span>
      <span className="flex items-center gap-xs text-label text-text-2">
        {t('sources.title')}
        <ChevronRightIcon aria-hidden="true" className="size-4" />
      </span>
    </Link>
  )
}

function OverviewLayers(props: {
  company: CompanyNickname
  lake: LakeRead
  noReadableTables: boolean
  noSystem: boolean
  appCompanyId?: CompanyId
}) {
  const { t } = useTranslation('copies')
  if (props.noReadableTables) return <p className="font-medium">{t('noTableOfRole')}</p>
  if (props.noSystem) return <NoSystem />
  return (
    <div className="flex min-w-0 flex-col gap-md">
      <div className="flex flex-wrap items-center justify-between gap-x-md gap-y-xs">
        <h2 id="data-layers" className="text-label font-semibold">
          {t('overview.layers')}
        </h2>
        <Link
          from="/$company"
          to="/$company/data/catalog"
          params={{ company: props.company }}
          className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} w-fit`}
        >
          {t('overview.openCatalog')}
        </Link>
      </div>
      <section
        aria-labelledby="data-layers"
        className={
          props.appCompanyId === undefined
            ? 'grid min-w-0 grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-3'
            : 'grid min-w-0 grid-cols-1 gap-md sm:grid-cols-2 xl:grid-cols-4'
        }
      >
        {LAKE_LAYERS.map((layer) => (
          <LayerCountCard
            key={layer}
            variant="overview"
            company={props.company}
            layer={layer}
            lake={props.lake}
          />
        ))}
        {props.appCompanyId !== undefined && (
          <AppsCard variant="overview" company={props.company} companyId={props.appCompanyId} />
        )}
      </section>
    </div>
  )
}

export function DataHome({ companyId }: { companyId: CompanyId }) {
  const may = useMay()
  const { company } = companyRoute.useParams()
  const companyName = companyRoute.useRouteContext().company.name
  const { t } = useTranslation('copies')
  const lake = useLakeCatalog(companyId)
  // The waiting proposals are the treatment's: only who may propose one reads them.
  const treated = useTreatedTables(companyId, may.proposeTreatment)
  const connections = useQuery(connectionsQuery(companyId))
  const { sources } = useSources(companyId)
  const tables = lake.data?.tables ?? []
  const goldTables = (treated.data?.tables ?? []).filter(
    (table): table is GoldModel => table.layer === 'gold',
  )
  const failures = tables.filter(
    (table) => table.freshness.kind === 'COPY' && table.freshness.run.outcome === 'ERROR',
  )
  const nothing = lake.isSuccess && tables.length === 0
  const noReadableTables = nothing && !may.manageCopies
  const noSystem = nothing && may.manageCopies && noSystemLinked(connections.data)
  return (
    <OverviewPage
      header={{
        title: t('overview.title'),
        description: <p className="text-text-2">{t('overview.intro', { company: companyName })}</p>,
      }}
    >
      <OverviewLayers
        company={company}
        lake={lake}
        noReadableTables={noReadableTables}
        noSystem={noSystem}
        appCompanyId={may.viewAppData ? companyId : undefined}
      />
      <Attention
        company={company}
        proposals={goldTables.filter((model) => model.proposal !== null)}
        failures={failures}
        connections={connections.data?.connections ?? []}
        failuresAs="rows"
        fallen={sources.filter(isFallen)}
        onRetryProposals={treated.isError ? () => void treated.refetch() : undefined}
        onRetryConnections={connections.isError ? () => void connections.refetch() : undefined}
      />
      {!noSystem && !noReadableTables && (
        <div className="flex min-w-0 flex-col divide-y divide-line rounded-object bg-raised p-xs shadow-1">
          <Systems companyId={companyId} company={company} unreadSaid={failures.length > 0} />
          <RunsToday companyId={companyId} company={company} />
        </div>
      )}
    </OverviewPage>
  )
}

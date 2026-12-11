import type { CompanyId, LakeTableSummary } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { AccessLink } from '../../../components/access-link.tsx'
import { folderLinks } from '../../../components/folder-links.tsx'
import { ObjectColumn, ObjectPage, ObjectPath } from '../../../components/object-page.tsx'
import type { PageHeaderProps } from '../../../components/page-header.tsx'
import { SqlName } from '../../../components/sql-name.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { folderOf, sqlNameOf } from '../../../platform/lake-folders.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { MissingBadge, RunBadge } from '../../connectors/components/run-badge.tsx'
import { connectorName } from '../../connectors/utils/connection-sentences.ts'
import { WhoMoves } from '../../treatment/components/move-table.tsx'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { lakeOfText, tableTabName } from '../utils/copied-table-sentences.ts'
import { useMay } from '../utils/member.ts'
import { LakeTab } from '../utils/search.ts'
import { Runs } from './lake-runs.tsx'
import { Columns, Details, Overview } from './lake-tabs.tsx'

const route = getRouteApi('/_app/$company/data/lake/$tableId')

/** The Explorar link of a table (`<area>.<name>`), which the route file gives (web W6). */
type Explore = (table: string) => ReactNode

/** Dados, Bronze, the source's folder by the connector's name and, once it is read, the table. */
function Path(props: { companyId: CompanyId; table?: LakeTableSummary; system?: string }) {
  const { companyId, table } = props
  const links = folderLinks({
    companyId,
    layer: 'bronze',
    folder: table === undefined ? null : folderOf(table.name),
    ...(props.system !== undefined && { source: props.system }),
  })
  return <ObjectPath links={links} here={table && textOf(table.label)} />
}

const SEPARATOR = ' · '

/** The table's label first, then its name in the lake and where it came from, then how its last round ended. */
function headerOf(table: LakeTableSummary, system: string, actions: ReactNode): PageHeaderProps {
  return {
    actions,
    path: <span className="text-text-2">{lakeOfText(table.connection.name)}</span>,
    title: textOf(table.label),
    description: (
      <>
        <p className="flex flex-wrap items-center gap-x-md gap-y-xs">
          <SqlName name={sqlNameOf('bronze', table.name)} />
          <span className="font-mono text-fact text-text-2">
            {[system, table.source].join(SEPARATOR)}
          </span>
          {table.missing === null ? <RunBadge run={table.lastRun} /> : <MissingBadge />}
        </p>
        <WhoMoves />
      </>
    ),
  }
}

function Page(props: {
  companyId: CompanyId
  table: LakeTableSummary
  /** The connection's tables, whose labels the round's sentence names. */
  named: readonly LakeTableSummary[]
  system: string
  tables: number | null
  explore: Explore
}) {
  const { companyId, table, system } = props
  const may = useMay()
  const { tab = 'overview' } = route.useSearch()
  const navigate = route.useNavigate()
  const content: Record<LakeTab, ReactNode> = {
    overview: <Overview table={table} named={props.named} system={system} />,
    columns: <Columns table={table} system={system} />,
    runs: (
      <Runs
        companyId={companyId}
        table={table}
        named={props.named}
        system={system}
        tables={props.tables}
        running={table.lastRun?.outcome === 'RUNNING'}
      />
    ),
    details: <Details table={table} system={system} />,
  }
  return (
    <ObjectPage
      path={<Path companyId={companyId} table={table} system={system} />}
      header={headerOf(
        table,
        system,
        <>
          {props.explore(sqlNameOf('bronze', table.name))}
          <AccessLink
            may={may.manageDataGrants}
            companyId={companyId}
            layer="bronze"
            table={table.name}
          />
        </>,
      )}
      tabs={LakeTab.options.map((id) => ({ id, label: tableTabName(id), content: content[id] }))}
      tab={tab}
      onTab={(next) => void navigate({ search: { tab: next }, replace: true })}
    />
  )
}

/** One table of the lake, with the four tabs the Airbyte and Nekt source pages have; a table no longer copied says so. */
export function LakeDetail({ explore }: { explore: Explore }) {
  const { companyId } = route.useRouteContext()
  const { tableId } = route.useParams()
  const { manageCopies } = useMay()
  const lake = useQuery(lakeTablesListQuery(companyId))
  const connections = useQuery(connectionsQuery(companyId))
  if (lake.isPending || connections.isPending) return <Skeleton className="h-24 w-full" />
  if (lake.isError || connections.isError) {
    const retry = lake.isError ? lake : connections
    return (
      <ReadFailure text={i18n.t('copies:catalogFailed')} onRetry={() => void retry.refetch()} />
    )
  }
  const table = lake.data.find((one) => one.id === tableId)
  if (table === undefined) {
    return (
      <ObjectColumn path={<Path />}>
        <Empty>{i18n.t('copies:notCopiedAnymore')}</Empty>
      </ObjectColumn>
    )
  }
  const system = connectorName(connections.data.connectors, table.connection.connector)
  // The list holds what the person reads: it counts the round's tables only for who reads them all.
  const named = lake.data.filter((one) => one.connection.id === table.connection.id)
  const tables = manageCopies ? named.length : null
  return (
    <Page
      companyId={companyId}
      table={table}
      named={named}
      system={system}
      tables={tables}
      explore={explore}
    />
  )
}

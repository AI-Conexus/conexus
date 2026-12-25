import type {
  CompanyId,
  LakeTableName,
  LakeTableSummary,
  LakeTableView,
  listConnections,
  TreatedTable,
} from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { z } from 'zod'
import type { GridSelection } from '../../../components/data-grid.tsx'
import { folderLinks } from '../../../components/folder-links.tsx'
import { ObjectColumn, ObjectPage, ObjectPath } from '../../../components/object-page.tsx'
import { SidePanel } from '../../../components/side-panel.tsx'
import { SqlName } from '../../../components/sql-name.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { isNotFound } from '../../../platform/hub.ts'
import { folderOf, levelName, stepsOf } from '../../../platform/lake-folders.ts'
import { TableTab, tabOf } from '../../../platform/table-search.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { connectorName } from '../../connectors/utils/connection-sentences.ts'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { Moved } from '../../treatment/components/moved-table.tsx'
import { lakeTableQuery, lakeTablesListQuery } from '../api/lake-queries.ts'
import { useMay } from '../utils/member.ts'
import { useLayerFolders } from './layer-folders.tsx'
import { PanelBody } from './table-page-panel.tsx'
import {
  bronzeView,
  FailureBanner,
  TableActions,
  TableDescription,
  treatedView,
} from './table-page-parts.tsx'
import {
  AccessTab,
  ColumnsTab,
  LineageTab,
  QualityTab,
  RowsTab,
  RunsTab,
  useTabLabels,
} from './table-page-tabs.tsx'
import type { ListedView, TableView } from './table-page-view.ts'
import { bronzeReaders, factsView } from './table-page-view.ts'

const route = getRouteApi('/_app/$company/data/$layer/$table')

/**
 * The table's path: its layer and its folders. A Bronze folder is a source's, and every reader gets
 * the name the catalog gives it, not only who lists the copy (card #2358, B9).
 */
function TablePath(props: { companyId: CompanyId; view: TableView }) {
  const { view } = props
  const folders = useLayerFolders(props.companyId, view.layer)
  const folder = folderOf(view.name)
  const [system] = folder === null ? [] : stepsOf(folder)
  const source =
    view.layer === 'bronze' && system !== undefined && folders.status === 'ok'
      ? folders.faceOf(system).name
      : view.system
  return (
    <ObjectPath
      links={folderLinks({
        layer: view.layer,
        folder,
        ...(source !== null && { source }),
      })}
      here={view.label ?? undefined}
    />
  )
}

function tabContents(
  companyId: CompanyId,
  view: TableView,
  unread: (() => void) | null,
  onSelect: (selection: GridSelection) => void,
): Record<TableTab, ReactNode> {
  return {
    rows: <RowsTab companyId={companyId} view={view} onSelect={onSelect} />,
    columns: <ColumnsTab companyId={companyId} view={view} />,
    lineage: <LineageTab companyId={companyId} view={view} />,
    runs: <RunsTab companyId={companyId} view={view} unread={unread} />,
    quality: <QualityTab companyId={companyId} view={view} unread={unread} />,
    access: <AccessTab companyId={companyId} view={view} />,
  }
}

function Page(props: {
  companyId: CompanyId
  view: TableView
  tab: TableTab
  panel: boolean
  onPanel: (open: boolean) => void
  /** Reads again what only a tab or the panel asked for and did not come. */
  unread: (() => void) | null
}) {
  const { t } = useTranslation('copies')
  const { companyId, view, tab, panel, onPanel: setPanel, unread } = props
  const navigate = route.useNavigate()
  const [selection, setSelection] = useState<GridSelection | null>(null)
  const labels = useTabLabels(companyId, view)
  const contents = tabContents(companyId, view, unread, (next) => {
    setSelection(next)
    setPanel(true)
  })
  return (
    <ObjectPage
      path={<TablePath companyId={companyId} view={view} />}
      header={{
        title: <SqlName name={view.sqlName} />,
        actions: (
          <TableActions
            companyId={companyId}
            view={view}
            panel={panel}
            onPanel={() => setPanel(!panel)}
          />
        ),
        description: <TableDescription view={view} />,
      }}
      tabs={TableTab.options.map((id) => ({
        id,
        label: labels[id],
        content: contents[id],
      }))}
      tab={tab}
      onTab={(next) => void navigate({ search: { tab: next }, replace: true })}
      fill={{
        tab: 'rows',
        notice: view.failed ? <FailureBanner companyId={companyId} view={view} /> : undefined,
        side: (
          <SidePanel open={panel} title={t('table.panel')} onClose={() => setPanel(false)}>
            <PanelBody
              view={view}
              unread={unread}
              selection={selection}
              onRuns={() => void navigate({ search: { tab: 'runs' }, replace: true })}
            />
          </SidePanel>
        ),
      }}
    />
  )
}

/** A copy's page from the lists, or null until they hold it. */
function copiedView(read: {
  name: LakeTableName
  tables: readonly LakeTableSummary[] | undefined
  connections: z.infer<typeof listConnections.success.body> | undefined
  treated: readonly TreatedTable[] | undefined
  administers: boolean
}): ListedView | null {
  const { name, tables, connections, treated, administers } = read
  const copy = tables?.find((one) => one.name === name)
  if (copy === undefined || connections === undefined) return null
  const connection = connections.connections.find((one) => one.id === copy.connection.id)
  const named = tables?.filter((one) => one.connection.id === copy.connection.id) ?? []
  return bronzeView(
    copy,
    named,
    connectorName(connections.connectors, copy.connection.connector),
    connection?.slug ?? null,
    administers ? named.length : null,
    treated === undefined ? null : bronzeReaders(copy, treated),
  )
}

/** A treatment's table from the lists, or null until they hold it. */
function processedView(read: {
  layer: 'silver' | 'gold'
  name: LakeTableName
  copies: readonly LakeTableSummary[] | undefined
  treated: readonly TreatedTable[] | undefined
}): ListedView | null {
  const { layer, name, copies, treated } = read
  const found = treated?.find((one) => one.layer === layer && one.name === name)
  if (found === undefined) return null
  const copy = found.layer === 'silver' ? copies?.find((one) => one.id === found.id) : undefined
  return treatedView(found, copy, treated ?? [])
}

/**
 * What the page reads beyond the table itself, and only when it shows: the copy's own list for a
 * Bronze table (its system, rounds and missing source) and the treatments' list for a treated one.
 * Who administers the layer reads it with the page; a Bronze reader, when a tab or the panel asks.
 */
function useListed(companyId: CompanyId, table: LakeTableView, open: boolean) {
  const may = useMay()
  const { layer, name } = table
  const failed = factsView(table).failed
  const administers = layer === 'bronze' ? may.manageCopies : may.proposeTreatment
  const wanted = layer === 'bronze' ? administers || failed || open : administers
  const lake = useQuery({ ...lakeTablesListQuery(companyId), enabled: wanted })
  const connections = useQuery({
    ...connectionsQuery(companyId),
    enabled: wanted && layer === 'bronze',
  })
  // The Hub lists the treated tables only to who reads the treatments: to the rest, who reads a
  // Bronze table is not known.
  const treated = useTreatedTables(companyId, wanted && may.proposeTreatment)

  const needed = layer === 'bronze' ? [lake, connections] : [treated]
  const broken = wanted ? needed.filter((query) => query.isError) : []
  const retry = broken.length === 0 ? null : () => broken.forEach((query) => void query.refetch())
  return {
    view:
      layer === 'bronze'
        ? copiedView({
            name,
            tables: lake.data,
            connections: connections.data,
            treated: treated.data?.tables,
            administers: may.manageCopies,
          })
        : processedView({ layer, name, copies: lake.data, treated: treated.data?.tables }),
    // Who administers waits for the list, so the header never changes under them.
    holds: administers && needed.some((query) => query.isLoading),
    // The header of who administers is drawn from the list, so its failure takes the page. For
    // anyone else only a tab or the panel asked for it, and only those say it did not come.
    failed: administers ? retry : null,
    unread: administers ? null : retry,
  }
}

function TableBody(props: { companyId: CompanyId; table: LakeTableView }) {
  const { t } = useTranslation('copies')
  const { companyId, table } = props
  const tab = tabOf(TableTab, route.useSearch().tab) ?? 'rows'
  const [panel, setPanel] = useState(false)
  const listed = useListed(companyId, table, panel || tab !== 'rows')
  const path = <ObjectPath links={folderLinks({ layer: table.layer, folder: null })} />
  if (listed.holds || listed.failed !== null) {
    return (
      <ObjectColumn filled path={path}>
        {listed.failed === null ? (
          <Skeleton className="h-24 w-full" />
        ) : (
          <ReadFailure text={t('catalogFailed')} onRetry={listed.failed} />
        )}
      </ObjectColumn>
    )
  }
  return (
    <Page
      companyId={companyId}
      view={{ ...(listed.view ?? factsView(table)), writtenAt: table.writtenAt }}
      tab={tab}
      panel={panel}
      onPanel={setPanel}
      unread={listed.unread}
    />
  )
}

/** A table outside the person's reach, or none at all: the same page (S10), and where a moved one went. */
export function MissingTable() {
  const { t } = useTranslation('copies')
  const { companyId } = route.useRouteContext()
  const { layer, table } = route.useParams()
  const may = useMay()
  const notFound = <Empty>{t('table.notFound')}</Empty>
  if (layer === 'bronze') {
    return (
      <ObjectColumn filled path={<ObjectPath links={folderLinks({ layer, folder: null })} />}>
        {notFound}
      </ObjectColumn>
    )
  }
  return (
    <ObjectColumn
      filled
      path={
        <ObjectPath
          links={folderLinks({ layer, folder: folderOf(table) })}
          here={levelName(table)}
        />
      }
    >
      {may.proposeTreatment ? (
        <Moved companyId={companyId} layer={layer} table={table} missing={notFound} />
      ) : (
        notFound
      )}
    </ObjectColumn>
  )
}

/** The Hub did not answer the table. */
export function TableReadFailure() {
  const { t } = useTranslation('copies')
  const router = useRouter()
  const { layer } = route.useParams()
  return (
    <ObjectColumn filled path={<ObjectPath links={folderLinks({ layer, folder: null })} />}>
      <ReadFailure text={t('catalogFailed')} onRetry={() => void router.invalidate()} />
    </ObjectColumn>
  )
}

/** One table of any layer, open on its rows, with the same six tabs. */
export function TablePage() {
  const { t } = useTranslation('copies')
  const { companyId } = route.useRouteContext()
  const { layer, table } = route.useParams()
  const read = useQuery(lakeTableQuery(companyId, layer, table))
  // A table that left while the page is open, moved or ungranted, is missing as one never there.
  if (isNotFound(read.error)) return <MissingTable />
  if (read.data === undefined) {
    return (
      <ObjectColumn filled path={<ObjectPath links={folderLinks({ layer, folder: null })} />}>
        {read.isError ? (
          <ReadFailure text={t('catalogFailed')} onRetry={() => void read.refetch()} />
        ) : (
          <Skeleton className="h-24 w-full" />
        )}
      </ObjectColumn>
    )
  }
  return <TableBody key={`${layer}.${table}`} companyId={companyId} table={read.data} />
}

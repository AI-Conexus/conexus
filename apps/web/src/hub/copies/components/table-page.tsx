import type { CompanyId, LakeTableName } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GridSelection } from '../../../components/data-grid.tsx'
import { folderLinks } from '../../../components/folder-links.tsx'
import { ObjectColumn, ObjectPage, ObjectPath } from '../../../components/object-page.tsx'
import { SidePanel } from '../../../components/side-panel.tsx'
import { SqlName } from '../../../components/sql-name.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Badge } from '../../../components/ui/badge.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { folderOf, levelName } from '../../../platform/lake-folders.ts'
import { TableTab, tabOf } from '../../../platform/table-search.ts'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { connectorName } from '../../connectors/utils/connection-sentences.ts'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { Moved } from '../../treatment/components/moved-table.tsx'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { useMay } from '../utils/member.ts'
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
  useColumnCount,
} from './table-page-tabs.tsx'
import type { TableView } from './table-page-view.ts'
import { bronzeReaders } from './table-page-view.ts'

const route = getRouteApi('/_app/$company/data/$layer/$table')

/** The table's path: its layer, its folders and, for a copy, its system. */
function TablePath(props: { view: TableView }) {
  const { view } = props
  return (
    <ObjectPath
      links={folderLinks({
        layer: view.layer,
        folder: folderOf(view.name),
        ...(view.system !== null && { source: view.system }),
      })}
      here={view.label ?? undefined}
    />
  )
}

/** A tab's name with the chip the capture puts on Execuções and Qualidade of a failed table. */
function Signalled(props: { label: string; failed: boolean }) {
  const { t } = useTranslation('copies')
  return (
    <>
      {props.label}
      {/* The trigger's gap draws the space; this one keeps it in the tab's name. */}
      {props.failed && ' '}
      {props.failed && <Badge>{t('table.tabs.fell')}</Badge>}
    </>
  )
}

function useTabLabels(companyId: CompanyId, view: TableView): Record<TableTab, ReactNode> {
  const { t } = useTranslation('copies')
  const columnCount = useColumnCount(companyId, view)
  return {
    rows: t('table.tabs.rows'),
    columns: t('table.tabs.columns', { count: columnCount }),
    lineage: t('table.tabs.lineage'),
    runs: <Signalled label={t('table.tabs.runs')} failed={view.failed} />,
    quality: <Signalled label={t('table.tabs.quality')} failed={view.failed} />,
    access: t('table.tabs.access'),
  }
}

function Page(props: { companyId: CompanyId; view: TableView }) {
  const { t } = useTranslation('copies')
  const { companyId, view } = props
  const tab = tabOf(TableTab, route.useSearch().tab) ?? 'rows'
  const navigate = route.useNavigate()
  const [panel, setPanel] = useState(false)
  const [selection, setSelection] = useState<GridSelection | null>(null)
  const labels = useTabLabels(companyId, view)
  const contents: Record<TableTab, ReactNode> = {
    rows: (
      <RowsTab
        companyId={companyId}
        view={view}
        onSelect={(next) => {
          setSelection(next)
          setPanel(true)
        }}
      />
    ),
    columns: <ColumnsTab companyId={companyId} view={view} />,
    lineage: <LineageTab companyId={companyId} view={view} />,
    runs: <RunsTab companyId={companyId} view={view} />,
    quality: <QualityTab companyId={companyId} view={view} />,
    access: <AccessTab companyId={companyId} view={view} />,
  }
  return (
    <ObjectPage
      path={<TablePath view={view} />}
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
              selection={selection}
              onRuns={() => void navigate({ search: { tab: 'runs' }, replace: true })}
            />
          </SidePanel>
        ),
      }}
    />
  )
}

function BronzePage(props: { companyId: CompanyId; name: string }) {
  const { t } = useTranslation('copies')
  const { companyId, name } = props
  const may = useMay()
  const lake = useQuery(lakeTablesListQuery(companyId))
  const connections = useQuery(connectionsQuery(companyId))
  // The Hub lists the treated tables only to who reads the treatments: to the rest, who reads a
  // Bronze table is not known.
  const treated = useTreatedTables(companyId, may.proposeTreatment)
  const layer = <ObjectPath links={folderLinks({ layer: 'bronze', folder: null })} />
  if (lake.isPending || connections.isPending) {
    return (
      <ObjectColumn filled path={layer}>
        <Skeleton className="h-24 w-full" />
      </ObjectColumn>
    )
  }
  if (lake.isError || connections.isError) {
    const retry = lake.isError ? lake : connections
    return (
      <ObjectColumn filled path={layer}>
        <ReadFailure text={t('catalogFailed')} onRetry={() => void retry.refetch()} />
      </ObjectColumn>
    )
  }
  const table = lake.data.find((one) => one.name === name)
  if (table === undefined) {
    return (
      <ObjectColumn filled path={layer}>
        <Empty>{t('table.notFound')}</Empty>
      </ObjectColumn>
    )
  }
  const connection = connections.data.connections.find((one) => one.id === table.connection.id)
  const system = connectorName(connections.data.connectors, table.connection.connector)
  const named = lake.data.filter((one) => one.connection.id === table.connection.id)
  const view = bronzeView(
    table,
    named,
    system,
    connection?.slug ?? null,
    may.manageCopies ? named.length : null,
    treated.data === undefined ? null : bronzeReaders(table, treated.data.tables),
  )
  return <Page companyId={companyId} view={view} />
}

function TreatedPage(props: {
  companyId: CompanyId
  layer: 'silver' | 'gold'
  name: LakeTableName
}) {
  const { t } = useTranslation('copies')
  const { companyId, layer, name } = props
  // The Hub lists the treated tables only to who reads the treatments; to the rest, as to a name it
  // does not hold, the address is not found (S10).
  const reads = useMay().proposeTreatment
  const treated = useTreatedTables(companyId, reads)
  const copied = useQuery(lakeTablesListQuery(companyId))
  const table = treated.data?.tables.find((one) => one.layer === layer && one.name === name)
  if (reads && table !== undefined) {
    const copy =
      table.layer === 'silver' ? copied.data?.find((one) => one.id === table.id) : undefined
    return (
      <Page companyId={companyId} view={treatedView(table, copy, treated.data?.tables ?? [])} />
    )
  }
  const notFound = <Empty>{t('table.notFound')}</Empty>
  // A table just moved is not in the list until it is read again.
  const reading = treated.isPending || treated.isFetching
  return (
    <ObjectColumn
      filled
      path={
        <ObjectPath links={folderLinks({ layer, folder: folderOf(name) })} here={levelName(name)} />
      }
    >
      {!reads && notFound}
      {reads && reading && <Skeleton className="h-24 w-full" />}
      {reads && treated.isError && !reading && (
        <ReadFailure text={t('catalogFailed')} onRetry={() => void treated.refetch()} />
      )}
      {reads && treated.isSuccess && !reading && (
        <Moved companyId={companyId} layer={layer} table={name} missing={notFound} />
      )}
    </ObjectColumn>
  )
}

/** One table of any layer, open on its rows, with the same six tabs. */
export function TablePage() {
  const { companyId } = route.useRouteContext()
  const { layer, table } = route.useParams()
  if (layer === 'bronze') return <BronzePage companyId={companyId} name={table} />
  return <TreatedPage companyId={companyId} layer={layer} name={table} />
}

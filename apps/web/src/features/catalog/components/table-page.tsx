import type { CompanyId, LakeTableName, LakeTableView, MovedTableId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { GridSelection } from '../../../components/data-grid.tsx'
import { folderLinks } from '../../../components/folder-links.tsx'
import { ObjectColumn, ObjectPage, ObjectPath } from '../../../components/object-page.tsx'
import { SidePanel } from '../../../components/side-panel.tsx'
import { SqlName } from '../../../components/sql-name.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { isNotFound } from '../../../lib/hub.ts'
import { folderOf, levelName, stepsOf } from '../../../lib/lake-folders.ts'
import { TableTab, tabOf } from '../../../lib/table-search.ts'
import { useMoveWindow } from '../../transformation/components/move-table.tsx'
import { Moved } from '../../transformation/components/moved-table.tsx'
import { lakeTableQuery } from '../api/lake-queries.ts'
import { useMay } from '../utils/member.ts'
import { useLayerFolders } from './layer-folders.tsx'
import { useListed } from './table-page-listed.ts'
import { PanelBody } from './table-page-panel.tsx'
import { FailureBanner, TableActions, TableNotes, TableState } from './table-page-parts.tsx'
import {
  AccessTab,
  ColumnsTab,
  LineageTab,
  QualityTab,
  RowsSummary,
  RowsTab,
  RunsTab,
  useTabLabels,
  useWritten,
} from './table-page-tabs.tsx'
import type { TableView } from './table-page-view.ts'
import { factsView } from './table-page-view.ts'
import { TreeButton } from './tree-button.tsx'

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
  // Beside the tree button a phone keeps the way back and the path on one line, cut where it must be.
  // The row takes a line of text's height there, so the rows of the table start higher.
  return (
    <div className="flex items-center gap-sm max-md:-my-1.5">
      <TreeButton icon />
      <ObjectPath
        links={folderLinks({
          layer: view.layer,
          folder,
          ...(source !== null && { source }),
        })}
        here={view.label ?? undefined}
        oneLine
      />
    </div>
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
  onMove: (table: LakeTableName, tableId: MovedTableId) => void
}) {
  const { t } = useTranslation('copies')
  const { companyId, view, tab, panel, onPanel: setPanel, unread } = props
  const navigate = route.useNavigate()
  const [selection, setSelection] = useState<GridSelection | null>(null)
  const labels = useTabLabels(companyId, view)
  const written = useWritten(companyId, view)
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
            onMove={props.onMove}
          />
        ),
        foot: (
          <>
            <TableState view={view} written={written} />
            <TableNotes view={view} />
          </>
        ),
        beside: 'wide',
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
        aside: tab === 'rows' ? <RowsSummary companyId={companyId} view={view} /> : undefined,
        notice: view.failed ? <FailureBanner companyId={companyId} view={view} /> : undefined,
        side: (
          <SidePanel
            open={panel}
            title={t('table.panel')}
            heading={t('table.details')}
            onClose={() => setPanel(false)}
          >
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

function TableBody(props: {
  companyId: CompanyId
  table: LakeTableView
  onMove: (table: LakeTableName, tableId: MovedTableId) => void
}) {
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
      view={{ ...(listed.view ?? factsView(listed.table)), writtenAt: table.writtenAt }}
      tab={tab}
      panel={panel}
      onPanel={setPanel}
      unread={listed.unread}
      onMove={props.onMove}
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

/** The table of the address, or what stands in its place. */
function TableAt(props: { onMove: (table: LakeTableName, tableId: MovedTableId) => void }) {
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
  return (
    <TableBody
      key={`${layer}.${table}`}
      companyId={companyId}
      table={read.data}
      onMove={props.onMove}
    />
  )
}

/** One table of any layer, open on its rows, with the same six tabs. */
export function TablePage() {
  const { companyId } = route.useRouteContext()
  const { layer } = route.useParams()
  const navigate = route.useNavigate()
  const moves = useMoveWindow(companyId, layer === 'gold' ? 'gold' : 'silver', {
    onMoved: (name) => void navigate({ params: { table: name }, search: {}, replace: true }),
  })
  return (
    <>
      <TableAt onMove={moves.moveInto} />
      {moves.dialog}
    </>
  )
}

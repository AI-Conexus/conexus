import type {
  CompanyId,
  Connection,
  LakeFolder,
  LakeLayer,
  LakeTableName,
  LakeTableSummary,
  TreatedTable,
} from '@conexus/hub-api'
import { Link, useParams, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { AccessLink } from '../../../components/access-link.tsx'
import { folderLinks } from '../../../components/folder-links.tsx'
import type { LayerColumn, LayerFolder } from '../../../components/layer-list.tsx'
import { LayerList, RowLink } from '../../../components/layer-list.tsx'
import { ObjectPath } from '../../../components/object-page.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { count } from '../../../platform/dates.ts'
import { dataSearchOf } from '../../../platform/data-search.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import {
  folderOf,
  levelName,
  sqlNameOf,
  stepsOf,
  tableCount,
} from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { WhoMoves, useRowMoves } from '../../treatment/components/move-table.tsx'
import { Approve } from '../../treatment/components/approve.tsx'
import { NewTreatment } from '../../treatment/components/new-treatment.tsx'
import { isBad, rowText } from '../../treatment/utils/quality-sentences.ts'
import { proposalLine } from '../../treatment/utils/run-sentences.ts'
import { RunBar } from '../../treatment/components/run-bar.tsx'
import { useTreatedTables } from '../../treatment/api/queries.ts'
import { connectionsOfData } from '../utils/data-systems.ts'
import type { TableFreshness } from '../utils/freshness.ts'
import { freshnessText } from '../utils/freshness.ts'
import { useMay } from '../utils/member.ts'
import { AppsLayer } from './apps-layer.tsx'
import type { LayerFolders } from './layer-folders.tsx'
import { useFolderRows, useLayerFolders } from './layer-folders.tsx'
import { NewFolder } from './new-folder.tsx'

/** A table of a lake layer as the catalog lists it: the same row for Bronze, Prata and Ouro. */
type CatalogRow = {
  name: LakeTableName
  label: string
  description: string
  freshness: TableFreshness
  rows: number | null
  connectionId: string | null
  /** What the last treatment run left, when the table is treated: its rows and hour, or why it failed. */
  note: { text: string; bad: boolean } | null
  /** The treatment behind a Ouro row, whose proposal waits for the yes until the Tratamentos page takes it. */
  model: Extract<TreatedTable, { layer: 'gold' }> | null
}

function bronzeRow(table: LakeTableSummary): CatalogRow {
  return {
    name: table.name,
    label: textOf(table.label),
    description: '',
    freshness: { kind: 'bronze', lastRun: table.lastRun },
    rows: table.rows,
    connectionId: table.connection.id,
    note: null,
    model: null,
  }
}

function treatedRow(table: TreatedTable, all: readonly TreatedTable[]): CatalogRow {
  return {
    name: table.name,
    label: table.layer === 'silver' ? textOf(table.label) : sqlNameOf('gold', table.name),
    description: table.layer === 'silver' ? textOf(table.description) : table.description,
    freshness: { kind: table.layer, lastRun: table.lastRun, lastBuiltAt: table.lastBuiltAt },
    rows: table.lastRun?.status === 'BUILT' ? table.lastRun.rows : null,
    connectionId: null,
    note: { text: rowText(table, all), bad: isBad(table) },
    model: table.layer === 'gold' ? table : null,
  }
}

function isFailed(row: CatalogRow): boolean {
  const { freshness } = row
  return freshness.kind === 'bronze'
    ? freshness.lastRun?.outcome === 'ERROR'
    : freshness.lastRun?.status === 'FAILED'
}

function FolderNotFound({ layer }: { layer: LakeLayer }) {
  const { t } = useTranslation('copies')
  return (
    <div className="flex flex-col items-start gap-sm">
      <p className="font-medium">{t('folderNotFound')}</p>
      <Link
        from="/$company"
        to="/$company/data/catalog"
        search={dataSearchOf(layer)}
        className="text-text-2 underline underline-offset-2"
      >
        {t('backToLayer', { layer: layerName(layer) })}
      </Link>
    </div>
  )
}

function EmptyFolder({ layer, folder }: { layer: LakeLayer; folder: LakeFolder }) {
  const { t } = useTranslation('copies')
  return (
    <div className="flex flex-col gap-xs wrap-anywhere">
      <p className="font-medium">{t('emptyFolder')}</p>
      {/* Bronze has no move: a Bronze table stays in its source's folder. */}
      {layer !== 'bronze' && (
        <Empty>{t('emptyFolderHint', { layer: layerName(layer), folder })}</Empty>
      )}
    </div>
  )
}

function NoSystem() {
  const { t } = useTranslation('copies')
  return (
    <div className="flex flex-col items-start gap-sm">
      <p className="font-medium">{t('noSystem')}</p>
      <Empty>{t('noSystemHint')}</Empty>
      <Link
        from="/$company"
        to="/$company/integrations"
        className="text-text-2 underline underline-offset-2"
      >
        {t('linkSystem')}
      </Link>
    </div>
  )
}

/** A folder with a table that failed says so on top, with the way to bring it back. */
function FailedNotice(props: {
  layer: LakeLayer
  failed: readonly CatalogRow[]
  connections: readonly Connection[]
}) {
  const { t } = useTranslation('copies')
  const { layer, failed, connections } = props
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const first = failed[0]
  if (first === undefined) return null
  const connection = connections.find((one) => one.id === first.connectionId)
  const href =
    connection === undefined
      ? router.buildLocation({
          to: '/$company/data/$layer/$table',
          params: { company, layer, table: first.name },
        }).href
      : router.buildLocation({
          to: '/$company/integrations/$connection',
          params: { company, connection: connection.slug ?? connection.id },
        }).href
  return (
    <Alert tone="danger">
      <div className="flex flex-wrap items-center justify-between gap-md">
        <span>{t('layerPage.failed', { count: failed.length })}</span>
        <Link to={href} className="font-medium underline underline-offset-2">
          {connection === undefined ? t('overview.openTable') : t('overview.reconnect')}
        </Link>
      </div>
    </Alert>
  )
}

function columnsOf(
  companyId: CompanyId,
  layer: LakeLayer,
  menu: ((name: LakeTableName) => ReactNode) | null,
): readonly LayerColumn<CatalogRow>[] {
  const columns: LayerColumn<CatalogRow>[] = [
    {
      id: 'name',
      header: i18n.t('copies:layerPage.name'),
      cell: (row) => (
        <div className="flex min-w-0 flex-col gap-xs">
          <RowLink className="w-fit font-medium">{row.label}</RowLink>
          {row.note !== null && row.note.text !== '' && (
            <span className={row.note.bad ? 'text-danger-text' : 'text-text-2 tabular-nums'}>
              {row.note.text}
            </span>
          )}
          {row.model?.proposal != null && (
            <span className="text-text-2">{proposalLine(row.model.proposal.number)}</span>
          )}
          {row.label !== sqlNameOf(layer, row.name) && (
            <span className="wrap-anywhere font-mono text-fact text-text-2">
              {sqlNameOf(layer, row.name)}
            </span>
          )}
        </div>
      ),
    },
    {
      id: 'description',
      header: i18n.t('copies:layerPage.description'),
      leavesOnPhone: true,
      cell: (row) => <span className="break-words text-text-2">{row.description}</span>,
    },
    {
      id: 'freshness',
      header: i18n.t('copies:layerPage.freshness'),
      width: 'lg:w-64',
      cell: (row) => (
        <span className={isFailed(row) ? 'text-danger-text' : 'text-text-2'}>
          {freshnessText(row.freshness)}
        </span>
      ),
    },
    {
      id: 'rows',
      header: i18n.t('copies:layerPage.rows'),
      width: 'lg:w-28',
      align: 'right',
      leavesOnPhone: true,
      cell: (row) => (
        <span className="tabular-nums">{row.rows === null ? '' : count(row.rows)}</span>
      ),
    },
  ]
  if (layer === 'gold') {
    columns.push({
      id: 'approval',
      header: null,
      leavesOnPhone: true,
      width: 'lg:w-52',
      align: 'right',
      cell: (row) =>
        row.model?.proposal == null ? null : (
          <Approve
            companyId={companyId}
            modelId={row.model.id}
            name={row.model.name}
            proposal={row.model.proposal}
          />
        ),
    })
  }
  if (menu !== null) {
    columns.push({
      id: 'move',
      header: null,
      width: 'lg:w-16',
      align: 'right',
      cell: (row) => menu(row.name),
    })
  }
  return columns
}

function LayerTable(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder | null
  folders: readonly LayerFolder[]
  rows: readonly CatalogRow[]
  empty: ReactNode
}) {
  const { companyId, layer, rows } = props
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const moves = useRowMoves(companyId, layer === 'gold' ? 'gold' : 'silver')
  const movable = layer !== 'bronze'
  return (
    <>
      {movable && moves.dialog}
      <LayerList
        label={layerName(layer)}
        folders={props.folders}
        rows={rows}
        columns={columnsOf(companyId, layer, movable ? moves.menu : null)}
        rowKey={(row) => row.name}
        rowHref={(row) =>
          router.buildLocation({
            to: '/$company/data/$layer/$table',
            params: { company, layer, table: row.name },
          }).href
        }
        empty={props.empty}
      />
    </>
  )
}

/** The table rows of the layer, and the data that says what is behind them, once its folders are read. */
function useLayerRows(companyId: CompanyId, layer: LakeLayer, folders: LayerFolders) {
  const treated = useTreatedTables(companyId, layer !== 'bronze')
  if (layer === 'bronze') {
    return {
      status: 'ok' as const,
      rows: (folders.status === 'ok' ? (folders.sources?.tables ?? []) : []).map(bronzeRow),
      treated: null,
    }
  }
  if (treated.isPending) return { status: 'pending' as const }
  if (treated.isError) return { status: 'error' as const, retry: () => void treated.refetch() }
  return {
    status: 'ok' as const,
    rows: treated.data.tables
      .filter((table) => table.layer === layer)
      .map((table) => treatedRow(table, treated.data.tables)),
    treated: treated.data,
  }
}

function LakeContent(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder | null
  folders: LayerFolders
}) {
  const { t } = useTranslation('copies')
  const { companyId, layer, folder, folders } = props
  const may = useMay()
  const folderRows = useFolderRows(layer, folders, folder)
  const read = useLayerRows(companyId, layer, folders)
  if (folders.status === 'pending' || read.status === 'pending') {
    return <Skeleton className="h-24 w-full" />
  }
  if (folders.status === 'error' || read.status === 'error') {
    const retry = folders.status === 'error' ? folders.retry : (read as { retry: () => void }).retry
    const text =
      layer === 'bronze' ? i18n.t('copies:catalogFailed') : i18n.t('treatment:readFailed')
    return <ReadFailure text={text} onRetry={retry} />
  }
  if (folder !== null && !folders.listed.some(({ path }) => path === folder)) {
    return <FolderNotFound layer={layer} />
  }
  if (read.treated?.lake === 'OUTDATED') {
    return <p className="font-medium">{i18n.t('treatment:outdatedLake')}</p>
  }
  const here = read.rows.filter((row) => folderOf(row.name) === folder)
  const inScope = read.rows.filter(
    (row) =>
      folder === null || (row.name as string) === folder || row.name.startsWith(`${folder}__`),
  )
  const connections = folders.sources?.connections ?? []
  let empty: ReactNode
  if (folder !== null) empty = <EmptyFolder layer={layer} folder={folder} />
  else if (layer === 'gold')
    empty = <p className="font-medium">{i18n.t('treatment:noTreatment')}</p>
  else if (layer !== 'bronze') empty = <Empty>{i18n.t('treatment:noTreated')}</Empty>
  else if (
    connectionsOfData(
      connections,
      folders.sources?.connectors ?? [],
      folders.sources?.tables ?? [],
      may.manageCopies,
    ).length > 0
  )
    empty = <Empty>{t('noTableCopied')}</Empty>
  else empty = may.manageCopies ? <NoSystem /> : <p className="font-medium">{t('noTableOfRole')}</p>
  const place = folder === null ? layerName(layer) : folders.faceOf(folder).name
  const total = folder === null ? read.rows.length : tableCount(folders.listed, folder)
  return (
    <div className="flex flex-col gap-lg">
      <FailedNotice layer={layer} failed={inScope.filter(isFailed)} connections={connections} />
      {layer === 'gold' && folder === null && may.proposeTreatment && (
        <div className="flex flex-wrap items-center gap-md">
          <NewTreatment companyId={companyId} />
        </div>
      )}
      {layer === 'silver' && folder === null && may.approveTreatment && (
        <RunBar companyId={companyId} run={read.treated?.lastRun ?? null} />
      )}
      <LayerTable
        companyId={companyId}
        layer={layer}
        folder={folder}
        folders={folderRows}
        rows={here}
        empty={empty}
      />
      {(here.length > 0 || folderRows.length > 0) && (
        <p className="text-label text-text-2">
          {t('layerPage.foot', { tables: t('tables', { count: total }), place })}
        </p>
      )}
    </div>
  )
}

function PathAndTitle(props: {
  layer: LakeLayer
  folder: LakeFolder | null
  folders: LayerFolders
  actions: ReactNode
}) {
  const { t } = useTranslation('common')
  const { layer, folder, folders } = props
  function nameOf(step: LakeFolder) {
    if (folders.status === 'ok') return folders.faceOf(step).name
    return layer === 'bronze' ? undefined : step.split('__').at(-1)
  }
  if (folder === null) {
    return (
      <PageHeader
        path={
          <ObjectPath
            links={folderLinks({ layer, folder: null }).slice(0, 1)}
            here={layerName(layer)}
          />
        }
        title={layerName(layer)}
        description={
          <>
            <p className="max-w-message text-text-2">{t(`layers.${layer}.lead`)}</p>
            <p className="text-text-2">
              <Trans
                t={t}
                i18nKey="layers.inSql"
                values={{ area: layer }}
                components={{ fact: <code className="font-mono text-fact" /> }}
              />
            </p>
          </>
        }
        actions={props.actions}
      />
    )
  }
  const name = nameOf(folder)
  const source = nameOf(stepsOf(folder)[0] ?? folder)
  return (
    <PageHeader
      path={
        <ObjectPath
          links={folderLinks({
            layer,
            folder: folderOf(folder),
            ...(source !== undefined && { source }),
          })}
          here={name}
        />
      }
      title={name ?? <Skeleton className="h-7 w-48" />}
      actions={props.actions}
    />
  )
}

function LakeLayerPage(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder | null
}) {
  const { companyId, layer, folder } = props
  const may = useMay()
  const folders = useLayerFolders(companyId, layer)
  const here =
    folder === null ||
    (folders.status === 'ok' && folders.listed.some(({ path }) => path === folder))
  const canMake = layer !== 'bronze' && here && (folder === null || stepsOf(folder).length === 1)
  const actions = (
    <>
      {canMake && (
        <NewFolder key={folder ?? layer} companyId={companyId} layer={layer} inside={folder} />
      )}
      {here && <AccessLink may={may.manageDataGrants} layer={layer} folder={folder} />}
    </>
  )
  return (
    <>
      <PathAndTitle layer={layer} folder={folder} folders={folders} actions={actions} />
      <WhoMoves />
      {layer !== 'bronze' && !may.proposeTreatment ? (
        <p className="font-medium">{i18n.t('copies:noTableOfRole')}</p>
      ) : (
        <LakeContent companyId={companyId} layer={layer} folder={folder} folders={folders} />
      )}
    </>
  )
}

function AppsPage({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  return (
    <>
      <PageHeader
        path={
          <ObjectPath
            links={folderLinks({ layer: 'bronze', folder: null }).slice(0, 1)}
            here={t('appsLayer')}
          />
        }
        title={t('appsLayer')}
      />
      <AppsLayer companyId={companyId} />
    </>
  )
}

/** A layer of the Catálogo, or one folder of it: path, name, the actions and the tables with their freshness. */
export function LayerPage(props: {
  companyId: CompanyId
  layer: LakeLayer | 'apps'
  folder: LakeFolder | null
}) {
  const { companyId, layer, folder } = props
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      {layer === 'apps' ? (
        <AppsPage companyId={companyId} />
      ) : (
        <LakeLayerPage companyId={companyId} layer={layer} folder={folder} />
      )}
    </div>
  )
}

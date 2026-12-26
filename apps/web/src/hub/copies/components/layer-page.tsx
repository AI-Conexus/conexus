import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { useParams, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { AccessLink } from '../../../components/access-link.tsx'
import { folderLinks } from '../../../components/folder-links.tsx'
import type { LayerFolder } from '../../../components/layer-list.tsx'
import { LayerList } from '../../../components/layer-list.tsx'
import { ListPage, ObjectPath } from '../../../components/object-page.tsx'
import type { PageHeaderProps } from '../../../components/page-header.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { dayOf } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { folderOf, stepsOf, tableCount } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { useRowMoves, WhoMoves } from '../../treatment/components/move-table.tsx'
import { connectionsOfData } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { AppsLayer } from './apps-layer.tsx'
import {
  BronzeNote,
  EmptyFolder,
  FailedNotice,
  FolderNotFound,
  NoSystem,
} from './catalog-notices.tsx'
import type { LayerFolders } from './layer-folders.tsx'
import { FolderHeadPlate, useFolderRows, useLayerFolders } from './layer-folders.tsx'
import type { CatalogRow } from './layer-rows.tsx'
import { columnsOf, isFailed, useLayerRows } from './layer-rows.tsx'
import { MoveHere } from './move-here.tsx'
import { NewFolder } from './new-folder.tsx'
import { TreeButton } from './tree-button.tsx'

function LayerTable(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder | null
  folders: readonly LayerFolder[]
  rows: readonly CatalogRow[]
  /** Every table of the layer, one of which an empty folder takes. */
  layerRows: readonly CatalogRow[]
  empty: (action: ReactNode) => ReactNode
}) {
  const { companyId, layer, folder, rows } = props
  const may = useMay()
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const moves = useRowMoves(
    companyId,
    layer === 'gold' ? 'gold' : 'silver',
    (name) => props.layerRows.find((row) => row.name === name)?.tableId ?? undefined,
  )
  const movable = layer !== 'bronze' && may.proposeTreatment
  const others = props.layerRows.map((row) => row.name).filter((name) => folderOf(name) !== folder)
  // Who may not move sees the button off, whatever tables they read; who may, only with one to bring.
  const offered = !may.manageDataGrants || others.length > 0
  const moveHere = layer !== 'bronze' && folder !== null && offered && (
    <MoveHere layer={layer} tables={others} onPick={(table) => moves.moveInto(table, folder)} />
  )
  return (
    <>
      {movable && moves.dialog}
      <LayerList
        label={layerName(layer)}
        folders={props.folders}
        rows={rows}
        columns={columnsOf(layer, movable ? moves.menu : null)}
        rowKey={(row) => row.name}
        rowHref={(row) =>
          router.buildLocation({
            to: '/$company/data/$layer/$table',
            params: { company, layer, table: row.name },
          }).href
        }
        empty={props.empty(moveHere)}
      />
    </>
  )
}

/** What an empty list of the layer says: a folder, a layer with nothing yet, or no system to copy from. */
function EmptyLayer(props: {
  layer: LakeLayer
  folder: LakeFolder | null
  folders: LayerFolders
  action: ReactNode
}) {
  const { t } = useTranslation('copies')
  const { layer, folder, folders, action } = props
  const may = useMay()
  if (folder !== null) return <EmptyFolder layer={layer} folder={folder} action={action} />
  if (layer !== 'bronze' && !may.proposeTreatment)
    return <p className="font-medium">{t('noTableOfRole')}</p>
  if (layer === 'gold') return <p className="font-medium">{i18n.t('treatment:noTreatment')}</p>
  if (layer !== 'bronze') return <Empty>{i18n.t('treatment:noTreated')}</Empty>
  const sources = folders.status === 'ok' ? folders.sources : undefined
  const systems = connectionsOfData(
    sources?.connections ?? [],
    sources?.connectors ?? [],
    sources?.tables ?? [],
    may.manageCopies,
  )
  if (systems.length > 0) return <Empty>{t('noTableCopied')}</Empty>
  return may.manageCopies ? <NoSystem /> : <p className="font-medium">{t('noTableOfRole')}</p>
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
  const read = useLayerRows(companyId, layer)
  if (folders.status === 'pending' || read.status === 'pending') {
    return <Skeleton className="h-24 w-full" />
  }
  const failedText =
    layer === 'bronze' ? i18n.t('copies:catalogFailed') : i18n.t('treatment:readFailed')
  if (folders.status === 'error') return <ReadFailure text={failedText} onRetry={folders.retry} />
  if (read.status === 'error') return <ReadFailure text={failedText} onRetry={read.retry} />
  // Who reads no treatment and was granted nothing here reads the role's sentence, at any address.
  if (
    layer !== 'bronze' &&
    !may.proposeTreatment &&
    folders.listed.length === 0 &&
    read.rows.length === 0
  )
    return <p className="font-medium">{t('noTableOfRole')}</p>
  if (folder !== null && !folders.listed.some(({ path }) => path === folder)) {
    return <FolderNotFound layer={layer} />
  }
  if (read.treated?.lake === 'OUTDATED') {
    return <p className="font-medium">{i18n.t('treatment:outdatedLake')}</p>
  }
  return (
    <LakeList
      companyId={companyId}
      layer={layer}
      folder={folder}
      folders={folders}
      folderRows={folderRows}
      rows={read.rows}
    />
  )
}

/** The notices, the list and the foot of a layer or folder that was read. */
function LakeList(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder | null
  folders: Extract<LayerFolders, { status: 'ok' }>
  folderRows: ReturnType<typeof useFolderRows>
  rows: readonly CatalogRow[]
}) {
  const { t } = useTranslation('copies')
  const { companyId, layer, folder, folders, folderRows, rows } = props
  const here = rows.filter((row) => folderOf(row.name) === folder)
  const inScope = rows.filter(
    (row) => folder === null || String(row.name) === folder || row.name.startsWith(`${folder}__`),
  )
  const connections = folders.sources?.connections ?? []
  const place = folder === null ? layerName(layer) : folders.faceOf(folder).name
  const total = folder === null ? rows.length : tableCount(folders.listed, folder)
  return (
    <div className="flex flex-col gap-xl">
      <FailedNotice layer={layer} failed={inScope.filter(isFailed)} connections={connections} />
      {layer === 'bronze' && <BronzeNote folder={folder} folders={folders} />}
      <LayerTable
        companyId={companyId}
        layer={layer}
        folder={folder}
        folders={folderRows}
        rows={here}
        layerRows={rows}
        empty={(action) => (
          <EmptyLayer layer={layer} folder={folder} folders={folders} action={action} />
        )}
      />
      {(here.length > 0 || folderRows.length > 0) && (
        <p className="text-label text-text-2">
          {t('layerPage.foot', { tables: t('tables', { count: total }), place })}
        </p>
      )}
    </div>
  )
}

/** The line under a folder's name: empty, or that the folder was made today and holds nothing. */
function FolderLine(props: { folder: LakeFolder; folders: LayerFolders }) {
  const { t } = useTranslation('copies')
  const { folder, folders } = props
  const madeAt = folders.status === 'ok' ? folders.madeAt.get(folder) : null
  const fresh =
    folders.status === 'ok' &&
    madeAt != null &&
    tableCount(folders.listed, folder) === 0 &&
    dayOf(madeAt) === dayOf(new Date().toISOString())
  if (!fresh) return <p className="mt-xs h-5" aria-hidden="true" />
  return <p className="mt-xs text-text-2">{t('folderMadeToday')}</p>
}

function usePathAndTitle(props: {
  layer: LakeLayer
  folder: LakeFolder | null
  folders: LayerFolders
  actions: ReactNode
}): { path: ReactNode; header: PageHeaderProps } {
  const { t } = useTranslation('common')
  const { layer, folder, folders } = props
  function nameOf(step: LakeFolder) {
    if (folders.status === 'ok') return folders.faceOf(step).name
    return layer === 'bronze' ? undefined : step.split('__').at(-1)
  }
  if (folder === null) {
    return {
      path: (
        <ObjectPath
          links={folderLinks({ layer, folder: null }).slice(0, 1)}
          here={layerName(layer)}
        />
      ),
      header: {
        title: layerName(layer),
        description: (
          <>
            <p className="mt-xs text-text-2">{t(`layers.${layer}.lead`)}</p>
            <TreeButton className="mt-lg" />
          </>
        ),
        actions: props.actions,
      },
    }
  }
  const name = nameOf(folder)
  const source = nameOf(stepsOf(folder)[0] ?? folder)
  return {
    path: (
      <ObjectPath
        links={folderLinks({
          layer,
          folder: folderOf(folder),
          ...(source !== undefined && { source }),
        })}
        here={name}
      />
    ),
    header: {
      title: name ?? <Skeleton className="h-7 w-48" />,
      // A folder has no description of its own (the founder's "6. A"): its line stays, and says
      // only that a folder made today holds nothing yet.
      description: <FolderLine folder={folder} folders={folders} />,
      actions: props.actions,
      ...(folders.status === 'ok' && { lead: <FolderHeadPlate face={folders.faceOf(folder)} /> }),
    },
  }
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
  const page = usePathAndTitle({ layer, folder, folders, actions })
  return (
    <ListPage path={page.path} header={page.header}>
      {/* Under the header: beside a folder's plate it would pull the plate off the name. */}
      {folder !== null && <TreeButton />}
      <WhoMoves />
      <LakeContent companyId={companyId} layer={layer} folder={folder} folders={folders} />
    </ListPage>
  )
}

function AppsPage({ companyId }: { companyId: CompanyId }) {
  const { t } = useTranslation('copies')
  return (
    <ListPage
      path={
        <ObjectPath
          links={folderLinks({ layer: 'bronze', folder: null }).slice(0, 1)}
          here={t('appsLayer')}
        />
      }
      header={{ title: t('appsLayer') }}
    >
      <AppsLayer companyId={companyId} />
    </ListPage>
  )
}

/** A layer of the Catálogo, or one folder of it: path, name, the actions and the tables with their freshness. */
export function LayerPage(props: {
  companyId: CompanyId
  layer: LakeLayer | 'apps'
  folder: LakeFolder | null
}) {
  const { companyId, layer, folder } = props
  if (layer === 'apps') return <AppsPage companyId={companyId} />
  return <LakeLayerPage companyId={companyId} layer={layer} folder={folder} />
}

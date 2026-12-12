import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { useParams, useRouter } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { AccessLink } from '../../../components/access-link.tsx'
import { folderLinks } from '../../../components/folder-links.tsx'
import type { LayerFolder } from '../../../components/layer-list.tsx'
import { LayerList } from '../../../components/layer-list.tsx'
import { ObjectPath } from '../../../components/object-page.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { folderOf, stepsOf, tableCount } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { useRowMoves, WhoMoves } from '../../treatment/components/move-table.tsx'
import { NewTreatment } from '../../treatment/components/new-treatment.tsx'
import { RunBar } from '../../treatment/components/run-bar.tsx'
import { connectionsOfData } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { AppsLayer } from './apps-layer.tsx'
import { EmptyFolder, FailedNotice, FolderNotFound, NoSystem } from './catalog-notices.tsx'
import type { LayerFolders } from './layer-folders.tsx'
import { useFolderRows, useLayerFolders } from './layer-folders.tsx'
import type { CatalogRow } from './layer-rows.tsx'
import { columnsOf, isFailed, useLayerRows } from './layer-rows.tsx'
import { NewFolder } from './new-folder.tsx'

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

/** What an empty list of the layer says: a folder, a layer with nothing yet, or no system to copy from. */
function EmptyLayer(props: { layer: LakeLayer; folder: LakeFolder | null; folders: LayerFolders }) {
  const { t } = useTranslation('copies')
  const { layer, folder, folders } = props
  const may = useMay()
  if (folder !== null) return <EmptyFolder layer={layer} folder={folder} />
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

/** The treatment actions that stay on the layer pages until their unit moves them. */
function TopActions(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder | null
  run: Parameters<typeof RunBar>[0]['run']
}) {
  const may = useMay()
  const { companyId, layer, folder } = props
  if (folder !== null) return null
  if (layer === 'gold' && may.proposeTreatment) {
    return (
      <div className="flex flex-wrap items-center gap-md">
        <NewTreatment companyId={companyId} />
      </div>
    )
  }
  if (layer === 'silver' && may.approveTreatment)
    return <RunBar companyId={companyId} run={props.run} />
  return null
}

function LakeContent(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder | null
  folders: LayerFolders
}) {
  const { t } = useTranslation('copies')
  const { companyId, layer, folder, folders } = props
  const _may = useMay()
  const folderRows = useFolderRows(layer, folders, folder)
  const read = useLayerRows(companyId, layer, folders)
  if (folders.status === 'pending' || read.status === 'pending') {
    return <Skeleton className="h-24 w-full" />
  }
  const failedText =
    layer === 'bronze' ? i18n.t('copies:catalogFailed') : i18n.t('treatment:readFailed')
  if (folders.status === 'error') return <ReadFailure text={failedText} onRetry={folders.retry} />
  if (read.status === 'error') return <ReadFailure text={failedText} onRetry={read.retry} />
  if (folder !== null && !folders.listed.some(({ path }) => path === folder)) {
    return <FolderNotFound layer={layer} />
  }
  if (read.treated?.lake === 'OUTDATED') {
    return <p className="font-medium">{i18n.t('treatment:outdatedLake')}</p>
  }
  const here = read.rows.filter((row) => folderOf(row.name) === folder)
  const inScope = read.rows.filter(
    (row) => folder === null || String(row.name) === folder || row.name.startsWith(`${folder}__`),
  )
  const connections = folders.sources?.connections ?? []
  const place = folder === null ? layerName(layer) : folders.faceOf(folder).name
  const total = folder === null ? read.rows.length : tableCount(folders.listed, folder)
  return (
    <div className="flex flex-col gap-lg">
      <FailedNotice layer={layer} failed={inScope.filter(isFailed)} connections={connections} />
      <TopActions
        companyId={companyId}
        layer={layer}
        folder={folder}
        run={read.treated?.lastRun ?? null}
      />
      <LayerTable
        companyId={companyId}
        layer={layer}
        folder={folder}
        folders={folderRows}
        rows={here}
        empty={<EmptyLayer layer={layer} folder={folder} folders={folders} />}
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

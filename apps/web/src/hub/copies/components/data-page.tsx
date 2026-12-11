import type { CompanyId, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import type { LayerFolder, LayerLevel } from '../../../components/layer-list.tsx'
import { LayerList } from '../../../components/layer-list.tsx'
import { SectionTitle } from '../../../components/list.tsx'
import { ObjectPath } from '../../../components/object-page.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { i18n } from '../../../platform/i18n.ts'
import { folderOf, levelName, stepsOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { ConnectorLogo } from '../../connectors/components/logo.tsx'
import { connectorName, stateBadge } from '../../connectors/utils/connection-sentences.ts'
import { runningForText } from '../../connectors/utils/lake-sentences.ts'
import { BusinessLayer } from '../../treatment/components/business-layer.tsx'
import { WhoMoves } from '../../treatment/components/move-table.tsx'
import { TreatedLayer } from '../../treatment/components/treated-layer.tsx'
import { lakeGroupText } from '../utils/copied-table-sentences.ts'
import { connectionsOfData } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { DataLayer, dataSearchOf, LAKE_LAYER_OF } from '../utils/search.ts'
import { AppsLayer } from './apps-layer.tsx'
import { LakeList } from './lake-list.tsx'
import type { BronzeSources, LayerFolders } from './layer-folders.tsx'
import { useFolderRows, useLayerFolders } from './layer-folders.tsx'
import { NewFolder } from './new-folder.tsx'

function NoSystem({ companyId }: { companyId: CompanyId }) {
  return (
    <div className="flex flex-col items-start gap-sm">
      <p className="font-medium">{i18n.t('copies:noSystem')}</p>
      <Empty>{i18n.t('copies:noSystemHint')}</Empty>
      <Link
        to="/companies/$companyId/integrations"
        params={{ companyId }}
        className="text-text-2 underline underline-offset-2"
      >
        {i18n.t('copies:linkSystem')}
      </Link>
    </div>
  )
}

function NoTableOfRole() {
  return <p className="font-medium">{i18n.t('copies:noTableOfRole')}</p>
}

function EmptyFolder({ layer, folder }: { layer: LakeLayer; folder: LakeFolder }) {
  return (
    <div className="flex flex-col gap-xs wrap-anywhere">
      <p className="font-medium">{i18n.t('copies:emptyFolder')}</p>
      {/* Bronze has no move: a Bronze table stays in its source's folder. */}
      {layer !== 'bronze' && (
        <Empty>{i18n.t('copies:emptyFolderHint', { layer: layerName(layer), folder })}</Empty>
      )}
    </div>
  )
}

function FolderNotFound({ companyId, layer }: { companyId: CompanyId; layer: LakeLayer }) {
  return (
    <div className="flex flex-col items-start gap-sm">
      <p className="font-medium">{i18n.t('copies:folderNotFound')}</p>
      <Link
        to="/companies/$companyId/data"
        params={{ companyId }}
        search={dataSearchOf(layer)}
        className="text-text-2 underline underline-offset-2"
      >
        {i18n.t('copies:backToLayer', { layer: layerName(layer) })}
      </Link>
    </div>
  )
}

/**
 * The **Bronze** layer: at its top, one folder per source; in a folder, the lake tables the person
 * reads there, by the connection that copies them.
 */
function BronzeLayer(props: {
  companyId: CompanyId
  folder: LakeFolder | null
  folders: readonly LayerFolder[]
  sources: BronzeSources
}) {
  const { companyId, folder, folders, sources } = props
  const { connections, connectors } = sources
  const { manageCopies } = useMay()
  const list = (
    <LayerList
      label={layerName('bronze')}
      folders={folders}
      rows={[]}
      columns={[]}
      rowKey={() => ''}
      rowHref={() => ''}
      empty={null}
    />
  )
  if (folder === null) {
    if (folders.length > 0) return list
    const linked = connectionsOfData(connections, connectors, sources.tables, manageCopies)
    if (linked.length > 0) return <Empty>{i18n.t('copies:noTableCopied')}</Empty>
    return manageCopies ? <NoSystem companyId={companyId} /> : <NoTableOfRole />
  }
  const here = sources.tables.filter((table) => folderOf(table.name) === folder)
  const groups = connectionsOfData(connections, connectors, here, false)
  if (groups.length === 0 && folders.length === 0) {
    return <EmptyFolder layer="bronze" folder={folder} />
  }
  return (
    <div className="flex flex-col gap-lg">
      {list}
      {groups.map((connection) => {
        const entry = connectors.find((one) => one.id === connection.connector)
        const system = connectorName(connectors, connection.connector)
        const tables = here.filter((table) => table.connection.id === connection.id)
        const badge =
          connection.state === 'ACTIVE'
            ? null
            : stateBadge(connection, entry?.auth ?? 'client_credentials')
        const state = badge?.text ?? null
        const open = tables.find((table) => table.lastRun?.outcome === 'RUNNING')?.lastRun
        const running = open ? runningForText(open.startedAt, sources.readAt) : null
        const title = lakeGroupText(connection.name, tables.length, state, running)
        return (
          <section key={connection.id} className="flex flex-col gap-sm">
            <span className="flex items-center gap-sm font-medium">
              {entry !== undefined && <ConnectorLogo entry={entry} small />}
              {title}
            </span>
            <LakeList
              companyId={companyId}
              tables={tables}
              system={system}
              name={connection.name}
            />
          </section>
        )
      })}
    </div>
  )
}

/** One lake layer at its top or in a folder, once its folders are read. */
function LakeContent(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder | null
  folders: LayerFolders
}) {
  const { companyId, layer, folder, folders } = props
  const rows = useFolderRows(companyId, layer, folders, folder)
  if (folders.status === 'pending') return <Skeleton className="h-24 w-full" />
  if (folders.status === 'error') {
    const text =
      layer === 'bronze' ? i18n.t('copies:catalogFailed') : i18n.t('treatment:readFailed')
    return <ReadFailure text={text} onRetry={folders.retry} />
  }
  if (folder !== null && !folders.listed.some(({ path }) => path === folder)) {
    return <FolderNotFound companyId={companyId} layer={layer} />
  }
  if (folders.sources !== null) {
    return (
      <BronzeLayer companyId={companyId} folder={folder} folders={rows} sources={folders.sources} />
    )
  }
  // Bronze is read with its sources, so only Prata and Ouro come this far.
  if (layer === 'bronze') return null
  const level: LayerLevel = {
    folder,
    folders: rows,
    emptyFolder: folder !== null && <EmptyFolder layer={layer} folder={folder} />,
  }
  return layer === 'silver' ? (
    <TreatedLayer companyId={companyId} level={level} />
  ) : (
    <BusinessLayer companyId={companyId} level={level} />
  )
}

/** The path and the name of a folder's page. A Bronze folder has no name until its source is read. */
function FolderHeader(props: {
  companyId: CompanyId
  layer: LakeLayer
  folder: LakeFolder
  folders: LayerFolders
  actions: ReactNode
}) {
  const { companyId, layer, folder, folders } = props
  function nameOf(step: LakeFolder) {
    if (folders.status === 'ok') return folders.faceOf(step).name
    return layer === 'bronze' ? undefined : levelName(step)
  }
  function to(key: string, text: string | undefined, search: ReturnType<typeof dataSearchOf>) {
    return (
      <Link key={key} to="/companies/$companyId/data" params={{ companyId }} search={search}>
        {text}
      </Link>
    )
  }
  const name = nameOf(folder)
  return (
    <PageHeader
      path={
        <ObjectPath
          links={[
            to('data', i18n.t('copies:title'), {}),
            to(layer, layerName(layer), dataSearchOf(layer)),
            ...stepsOf(folder)
              .slice(0, -1)
              .map((step) => to(step, nameOf(step), dataSearchOf(layer, step))),
          ]}
          here={name}
        />
      }
      title={name ?? <Skeleton className="h-7 w-48" />}
      actions={props.actions}
    />
  )
}

/** A lake layer's page: the layer's top under the header of Dados, or a folder under its own. */
function LakePage(props: { companyId: CompanyId; layer: LakeLayer; folder: LakeFolder | null }) {
  const { companyId, layer, folder } = props
  const may = useMay()
  const folders = useLayerFolders(companyId, layer)
  // A folder goes at the layer's top or inside a first-level one; Bronze's folders are its sources.
  const newFolder = layer !== 'bronze' &&
    may.proposeTreatment &&
    (folder === null || stepsOf(folder).length === 1) && (
      <NewFolder key={folder ?? layer} companyId={companyId} layer={layer} inside={folder} />
    )
  return (
    <>
      {folder === null ? (
        <>
          <DataHeader companyId={companyId} actions={newFolder} />
          <LayerHeading layer={layer} />
        </>
      ) : (
        <FolderHeader
          companyId={companyId}
          layer={layer}
          folder={folder}
          folders={folders}
          actions={newFolder}
        />
      )}
      {layer !== 'bronze' && may.proposeTreatment && <WhoMoves />}
      {layer !== 'bronze' && !may.proposeTreatment ? (
        <NoTableOfRole />
      ) : (
        <LakeContent companyId={companyId} layer={layer} folder={folder} folders={folders} />
      )}
    </>
  )
}

function DataHeader({ companyId, actions }: { companyId: CompanyId; actions?: ReactNode }) {
  const { t } = useTranslation('explorer')
  return (
    <PageHeader
      title={i18n.t('copies:title')}
      description={<p className="max-w-message text-text-2">{i18n.t('copies:intro')}</p>}
      actions={
        <>
          {actions}
          <Link
            to="/companies/$companyId/data/explorer"
            params={{ companyId }}
            className={buttonVariants()}
          >
            {t('title')}
          </Link>
        </>
      }
    />
  )
}

/** What the open layer holds, and the name a person writes for it in SQL. */
function LayerHeading({ layer }: { layer: LakeLayer }) {
  const { t } = useTranslation('common')
  return (
    <div className="flex flex-col gap-xs">
      <SectionTitle>{layerName(layer)}</SectionTitle>
      <p className="max-w-message text-text-2">{t(`layers.${layer}.lead`)}</p>
      <p className="text-text-2">
        <Trans
          t={t}
          i18nKey="layers.inSql"
          values={{ area: layer }}
          components={{ fact: <code className="font-mono text-fact" /> }}
        />
      </p>
    </div>
  )
}

export function DataPage(props: {
  companyId: CompanyId
  layer: DataLayer
  folder?: LakeFolder | undefined
}) {
  const { companyId } = props
  const may = useMay()
  const layer =
    props.layer === DataLayer.enum.apps && !may.viewAppData ? DataLayer.enum.raw : props.layer
  const lake = LAKE_LAYER_OF[layer]
  return (
    <div className="mx-auto flex w-full max-w-page flex-col gap-xl">
      {lake === null ? (
        <>
          <DataHeader companyId={companyId} />
          <AppsLayer companyId={companyId} />
        </>
      ) : (
        <LakePage companyId={companyId} layer={lake} folder={props.folder ?? null} />
      )}
    </div>
  )
}

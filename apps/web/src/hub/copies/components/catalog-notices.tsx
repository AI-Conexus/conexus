import type { Connection, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { Link, useParams, useRouter } from '@tanstack/react-router'
import { LockIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Empty } from '../../../components/states.tsx'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { dataSearchOf } from '../../../platform/data-search.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { useOpensTable } from '../utils/table-access.ts'
import type { LayerFolders } from './layer-folders.tsx'
import type { CatalogRow } from './layer-rows.tsx'

export function FolderNotFound({ layer }: { layer: LakeLayer }) {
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

/** A box for what a list has nothing to show yet, its edge dashed. */
function DashedBox({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-md rounded-object border border-line border-dashed p-xl wrap-anywhere">
      {children}
    </div>
  )
}

export function EmptyFolder({ layer, folder }: { layer: LakeLayer; folder: LakeFolder }) {
  const { t } = useTranslation('copies')
  return (
    <DashedBox>
      <p className="font-medium">{t('emptyFolder')}</p>
      {/* Bronze has no move: a Bronze table stays in its source's folder. */}
      {layer !== 'bronze' && (
        <Empty>{t('emptyFolderHint', { layer: layerName(layer), folder })}</Empty>
      )}
    </DashedBox>
  )
}

export function NoSystem() {
  const { t } = useTranslation('copies')
  return (
    <DashedBox>
      <p className="font-medium">{t('noSystem')}</p>
      <Empty>{t('noSystemHint')}</Empty>
      <Link
        from="/$company"
        to="/$company/integrations"
        className={buttonVariants({ variant: 'primary' })}
      >
        {t('linkSystem')}
      </Link>
    </DashedBox>
  )
}

/** Bronze is written by the copy alone: nothing is made or moved there, and its pages say so. */
export function BronzeNote(props: { folder: LakeFolder | null; folders: LayerFolders }) {
  const { t } = useTranslation('copies')
  const { folder, folders } = props
  if (folders.status !== 'ok') return null
  return (
    <p className="flex max-w-wide items-start gap-sm rounded-control bg-surface-3 px-md py-md text-label text-text-2">
      <LockIcon aria-hidden="true" className="mt-xs size-3 shrink-0" />
      <span className="wrap-anywhere">
        {folder === null ? (
          t('bronzeNote.layer')
        ) : (
          <Trans
            t={t}
            i18nKey="bronzeNote.folder"
            values={{ source: folders.faceOf(folder).name, folder }}
            components={{ fact: <code className="font-mono text-fact" /> }}
          />
        )}
      </span>
    </p>
  )
}

/** A folder with a table that failed says so on top, with the way to bring it back. */
export function FailedNotice(props: {
  layer: LakeLayer
  failed: readonly CatalogRow[]
  connections: readonly Connection[]
}) {
  const { t } = useTranslation('copies')
  const { layer, failed, connections } = props
  const router = useRouter()
  const { company } = useParams({ from: '/_app/$company' })
  const opens = useOpensTable()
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
    <AlertBox>
      <Alert tone="danger" className="min-w-0 flex-1">
        {t('layerPage.failed', { count: failed.length })}
      </Alert>
      {(connection !== undefined || opens(layer)) && (
        <Link to={href} className={buttonVariants({ variant: 'primary' })}>
          {connection === undefined ? t('overview.openTable') : t('overview.reconnect')}
        </Link>
      )}
    </AlertBox>
  )
}

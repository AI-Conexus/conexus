import type { Connection, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { Link, useParams, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { Empty } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { dataSearchOf } from '../../../platform/data-search.ts'
import { layerName } from '../../../platform/lake-layers.ts'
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

export function EmptyFolder({ layer, folder }: { layer: LakeLayer; folder: LakeFolder }) {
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

export function NoSystem() {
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
export function FailedNotice(props: {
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

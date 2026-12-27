import type { Connection, LakeFolder, LakeLayer } from '@conexus/hub-api'
import { Link, useParams } from '@tanstack/react-router'
import { LockIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Empty } from '../../../components/states.tsx'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { dataSearchOf } from '../../../platform/data-search.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import type { LayerFolders } from './layer-folders.tsx'
import type { CatalogRow } from './layer-rows.tsx'
import { RemedyLink } from './remedy-link.tsx'

export function FolderNotFound({ layer }: { layer: LakeLayer }) {
  const { t } = useTranslation('copies')
  return (
    <div className="flex flex-col items-start gap-sm">
      <p className="font-medium">{t('folderNotFound')}</p>
      <Link
        from="/$company"
        to="/$company/data/catalog"
        search={dataSearchOf(layer)}
        className={`${buttonVariants({ variant: 'ghost', size: 'sm' })} w-fit`}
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

export function EmptyFolder(props: {
  layer: LakeLayer
  folder: LakeFolder
  /** What fills it, where something does. */
  action?: ReactNode
}) {
  const { layer, folder, action } = props
  const { t } = useTranslation('copies')
  return (
    <DashedBox>
      <p className="font-medium">{t('emptyFolder')}</p>
      {/* Bronze has no move: a Bronze table stays in its source's folder. */}
      {layer !== 'bronze' && (
        <Empty>{t('emptyFolderHint', { layer: layerName(layer), folder })}</Empty>
      )}
      {action}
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
        to="/$company/data/sources"
        search={{ view: 'connectors' }}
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
  const { company } = useParams({ from: '/_app/$company' })
  const first = failed[0]
  if (first === undefined) return null
  const connection = connections.find((one) => one.id === first.connectionId)
  return (
    <AlertBox>
      <Alert tone="danger" className="min-w-0 flex-1 text-text">
        {t('layerPage.failed', { count: failed.length })}
      </Alert>
      {connection === undefined ? (
        <Link
          from="/$company"
          to="/$company/data/$layer/$table"
          params={{ company, layer, table: first.name }}
          className={buttonVariants({ variant: 'primary' })}
        >
          {t('overview.openTable')}
        </Link>
      ) : (
        <RemedyLink company={company} connection={connection} />
      )}
    </AlertBox>
  )
}

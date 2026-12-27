import type { LakeFolder, LakeLayer } from '@conexus/contracts'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { folderLinks } from '../../../components/folder-links.tsx'
import { LayerRing } from '../../../components/layer-glyph.tsx'
import { ObjectPath } from '../../../components/object-page.tsx'
import type { PageHeaderProps } from '../../../components/page-header.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { dayOf } from '../../../platform/dates.ts'
import { folderOf, stepsOf, tableCount } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import type { LayerFolders } from './layer-folders.tsx'
import { FolderHeadPlate } from './layer-folders.tsx'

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

export function usePathAndTitle(props: {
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
        description: <p className="text-text-2">{t(`layers.${layer}.lead`)}</p>,
        lead: (
          <span className="grid size-9 shrink-0 place-items-center">
            <LayerRing layer={layer} className="size-8" />
          </span>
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

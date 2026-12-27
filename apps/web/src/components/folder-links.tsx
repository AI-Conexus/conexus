import type { LakeFolder, LakeLayer } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import type { ReactElement } from 'react'
import { dataSearchOf } from '../platform/data-search.ts'
import { i18n } from '../platform/i18n.ts'
import { levelName, stepsOf } from '../platform/lake-folders.ts'
import { layerName } from '../platform/lake-layers.ts'

export function folderLinks(props: {
  layer: LakeLayer
  folder: LakeFolder | null
  source?: string
}): readonly ReactElement[] {
  const { layer, folder } = props
  function catalogLink(key: string, text: string, at?: LakeFolder) {
    return (
      <Link key={key} from="/$company" to="/$company/data/catalog" search={dataSearchOf(layer, at)}>
        {text}
      </Link>
    )
  }
  return [
    <Link key="data" from="/$company" to="/$company/data">
      {i18n.t('common:nav.data')}
    </Link>,
    catalogLink(layer, layerName(layer)),
    ...(folder === null ? [] : stepsOf(folder)).map((step, at) =>
      catalogLink(
        step,
        layer === 'bronze' && at === 0 && props.source !== undefined
          ? props.source
          : levelName(step),
        step,
      ),
    ),
  ]
}

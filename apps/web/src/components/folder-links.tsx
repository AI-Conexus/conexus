import type { LakeFolder, LakeLayer } from '@conexus/contracts'
import { Link } from '@tanstack/react-router'
import type { ReactElement } from 'react'
import { dataSearchOf } from '../lib/data-search.ts'
import { i18n } from '../lib/i18n.ts'
import { levelName, stepsOf } from '../lib/lake-folders.ts'
import { layerName } from '../lib/lake-layers.ts'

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

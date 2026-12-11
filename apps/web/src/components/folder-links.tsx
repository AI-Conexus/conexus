import type { LakeFolder, LakeLayer } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import type { ReactElement } from 'react'
import { dataSearchOf } from '../platform/data-search.ts'
import { i18n } from '../platform/i18n.ts'
import { levelName, stepsOf } from '../platform/lake-folders.ts'
import { layerName } from '../platform/lake-layers.ts'

/** The path's links above a table or a folder: Dados, the layer, then each folder (Bronze's by the connector's name). */
export function folderLinks(props: {
  layer: LakeLayer
  folder: LakeFolder | null
  /** Bronze's folder name on screen, from the table's connector. */
  source?: string
}): readonly ReactElement[] {
  const { layer, folder } = props
  function to(key: string, text: string, search: ReturnType<typeof dataSearchOf>) {
    return (
      <Link key={key} from="/$company" to="/$company/data" search={search}>
        {text}
      </Link>
    )
  }
  return [
    to('data', i18n.t('common:nav.data'), {}),
    to(layer, layerName(layer), dataSearchOf(layer)),
    ...(folder === null ? [] : stepsOf(folder)).map((step, at) =>
      to(
        step,
        layer === 'bronze' && at === 0 && props.source !== undefined
          ? props.source
          : levelName(step),
        dataSearchOf(layer, step),
      ),
    ),
  ]
}

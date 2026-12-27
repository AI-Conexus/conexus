import type { LakeLayer } from '@conexus/contracts'
import { i18n } from './i18n.ts'

/** The one name each layer of the lake has on screen (C26). */
export function layerName(layer: LakeLayer): string {
  return i18n.t(`common:layers.${layer}.name`)
}

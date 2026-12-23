import type { LakeLayer } from '@conexus/hub-api'
import { LAKE_LAYERS, LakeFolder } from '@conexus/hub-api'
import { z } from 'zod'

export const DataLayer = z.enum([...LAKE_LAYERS, 'apps'])
export type DataLayer = z.infer<typeof DataLayer>

export const DataSearch = z.object({
  layer: DataLayer.optional().catch(undefined),
  folder: LakeFolder.optional().catch(undefined),
})

export function dataSearchOf(layer: LakeLayer, folder?: LakeFolder) {
  return { layer, ...(folder === undefined ? {} : { folder }) }
}

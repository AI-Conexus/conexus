import type { LakeLayer } from '@conexus/contracts'
import { LAKE_LAYERS, LakeFolder } from '@conexus/contracts'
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

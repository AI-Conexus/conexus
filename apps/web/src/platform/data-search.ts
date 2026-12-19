import type { LakeLayer } from '@conexus/hub-api'
import { LAKE_LAYERS, LakeFolder } from '@conexus/hub-api'
import { z } from 'zod'

export const DataLayer = z.enum([...LAKE_LAYERS, 'apps'])
export type DataLayer = z.infer<typeof DataLayer>

export const DataSearch = z.object({
  layer: DataLayer.optional().catch(undefined),
  folder: LakeFolder.optional().catch(undefined),
})

const LEGACY_LAYERS = {
  raw: 'bronze',
  treated: 'silver',
  business: 'gold',
  apps: 'apps',
} as const satisfies Record<string, DataLayer>

export const LegacyDataSearch = DataSearch.extend({
  layer: z.enum(['raw', 'treated', 'business', 'apps']).optional().catch(undefined),
})

export function catalogSearchOf({ layer, folder }: z.infer<typeof LegacyDataSearch>) {
  if (layer === undefined && folder === undefined) return undefined
  return { layer: layer === undefined ? DataLayer.enum.bronze : LEGACY_LAYERS[layer], folder }
}

export function dataSearchOf(layer: LakeLayer, folder?: LakeFolder) {
  return { layer, ...(folder === undefined ? {} : { folder }) }
}

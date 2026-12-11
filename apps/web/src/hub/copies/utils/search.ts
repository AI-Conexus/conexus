import type { LakeLayer } from '@conexus/hub-api'
import { LakeFolder } from '@conexus/hub-api'
import { z } from 'zod'

/** The layer of the Dados page, a value of the address (web W18). */
export const DataLayer = z.enum(['raw', 'treated', 'business', 'apps'])
export type DataLayer = z.infer<typeof DataLayer>

/** The lake layer each page of Dados shows; Apps is not one. The address keeps its old words, for the links already sent. */
export const LAKE_LAYER_OF: Record<DataLayer, LakeLayer | null> = {
  raw: 'bronze',
  treated: 'silver',
  business: 'gold',
  apps: null,
}

export const DataSearch = z.object({
  layer: DataLayer.optional().catch(undefined),
  folder: LakeFolder.optional().catch(undefined),
})

const DATA_LAYER_OF: Record<LakeLayer, DataLayer | undefined> = {
  bronze: undefined,
  silver: 'treated',
  gold: 'business',
}

/** The address of a layer of Dados, or of a folder in it; Bronze is the one the address does not name. */
export function dataSearchOf(lake: LakeLayer, folder?: LakeFolder): z.infer<typeof DataSearch> {
  const layer = DATA_LAYER_OF[lake]
  return { ...(layer !== undefined && { layer }), ...(folder !== undefined && { folder }) }
}

/** The tabs of a copied table's page, a value of the address each (web W18). */
export const LakeTab = z.enum(['overview', 'columns', 'runs', 'details'])
export type LakeTab = z.infer<typeof LakeTab>

export const LakeTableSearch = z.object({ tab: LakeTab.optional().catch(undefined) })

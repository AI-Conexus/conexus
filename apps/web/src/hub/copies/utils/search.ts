import { z } from 'zod'

/** The layer of the Dados page, a value of the address (web W18). */
export const DataLayer = z.enum(['raw', 'treated', 'business', 'apps'])
export type DataLayer = z.infer<typeof DataLayer>

export const DataSearch = z.object({
  layer: DataLayer.optional().catch(undefined),
})

/** The tabs of a copied table's page, a value of the address each (web W18). */
export const LakeTab = z.enum(['overview', 'columns', 'runs', 'details'])
export type LakeTab = z.infer<typeof LakeTab>

export const LakeTableSearch = z.object({ tab: LakeTab.optional().catch(undefined) })

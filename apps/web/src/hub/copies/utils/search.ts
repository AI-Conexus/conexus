import { z } from 'zod'

/** The tabs of a copied table's page, a value of the address each (web W18). */
export const LakeTab = z.enum(['overview', 'columns', 'runs', 'details'])
export type LakeTab = z.infer<typeof LakeTab>

export const LakeTableSearch = z.object({ tab: LakeTab.optional().catch(undefined) })

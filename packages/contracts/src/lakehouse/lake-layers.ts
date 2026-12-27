/** The layers of a company's lake whose tables a person reads (C26). */
export const LAKE_LAYERS = ['bronze', 'silver', 'gold'] as const
export type LakeLayer = (typeof LAKE_LAYERS)[number]

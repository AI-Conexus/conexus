import { z } from 'zod'

/** The tabs of a treated table's page and of a treatment's page: one value of the address each (web W18). */
export const TreatedTab = z.enum(['overview', 'columns', 'quality', 'from', 'readBy'])
export const BusinessTab = z.enum(['overview', 'sql', 'quality', 'from', 'readBy', 'versions'])

export const TreatedSearch = z.object({ tab: TreatedTab.optional().catch(undefined) })
export const BusinessSearch = z.object({ tab: BusinessTab.optional().catch(undefined) })

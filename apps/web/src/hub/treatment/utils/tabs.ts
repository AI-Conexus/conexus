import { z } from 'zod'

/** The tabs of a treated table's page and of a treatment's page: one value of the address each (web W18). */
export const TreatedTab = z.enum(['overview', 'columns', 'quality', 'from', 'readBy'])
export const BusinessTab = z.enum(['overview', 'sql', 'quality', 'from', 'readBy', 'versions'])

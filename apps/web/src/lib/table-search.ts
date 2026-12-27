import { z } from 'zod'

/**
 * The search of a table's address, whatever its layer: the tab is any text, and the page of the
 * layer reads it with its own tabs (`tabOf`, web W18).
 */
export const TableSearch = z.object({ tab: z.string().optional().catch(undefined) })

/** The six tabs of a table's page, a value of the address each (web W18). */
export const TableTab = z.enum(['rows', 'columns', 'lineage', 'runs', 'quality', 'access'])
export type TableTab = z.infer<typeof TableTab>

/** The tab a page shows for the address's text; a tab the page lacks is none. */
export function tabOf<Tabs extends z.ZodType>(tabs: Tabs, raw: string | undefined) {
  return tabs.safeParse(raw).data
}

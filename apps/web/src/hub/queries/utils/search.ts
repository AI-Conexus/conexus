import { SavedQueryId } from '@conexus/contracts'
import { z } from 'zod'

/**
 * What the address says of the query on screen: a saved query by its id, or a table by the name the
 * catalog gives it (`<area>.<name>`, web W18) whose first rows the editor starts from. Any text is
 * kept: one that names nothing is answered on the page, never by an error page.
 */
export const QueriesSearch = z.object({
  table: z.string().optional().catch(undefined),
  saved: SavedQueryId.optional().catch(undefined),
})

import { z } from 'zod'

/**
 * The chosen table in the address, as the catalog names it (`<area>.<name>`, web W18). Any text is
 * kept: a name the catalog does not list is answered on the page, never by an error page.
 */
export const ExplorerSearch = z.object({ table: z.string().optional().catch(undefined) })

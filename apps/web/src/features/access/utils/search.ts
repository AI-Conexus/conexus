import { LAKE_LAYERS, LakeFolder, LakeTableName } from '@conexus/contracts'
import { z } from 'zod'
import type { Place } from './reach.ts'

/** The tab and the place of Acessos, values of the address (web W18); a value the page does not know is dropped. */
export const AccessSearch = z.object({
  tab: z.enum(['target', 'resource']).optional().catch(undefined),
  layer: z.enum(LAKE_LAYERS).optional().catch(undefined),
  folder: LakeFolder.optional().catch(undefined),
  table: LakeTableName.optional().catch(undefined),
})
export type AccessSearch = z.infer<typeof AccessSearch>

/** The address of a place on the tab "Por sistema e dado". */
export function searchOf(place: Place): AccessSearch {
  switch (place.kind) {
    case 'LAYER':
      return { tab: 'resource', layer: place.layer }
    case 'FOLDER':
      return { tab: 'resource', layer: place.layer, folder: place.folder }
    case 'TABLE':
      return { tab: 'resource', layer: place.layer, table: place.name }
    default:
      return place satisfies never
  }
}

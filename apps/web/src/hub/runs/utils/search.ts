import { z } from 'zod'

/** The filters of Execuções as the address carries them; a wrong value reads as none. */
export const RunsSearch = z.object({
  status: z.enum(['failed', 'ok']).optional().catch(undefined),
  kind: z.enum(['copy', 'treatment']).optional().catch(undefined),
  q: z.string().optional().catch(undefined),
  run: z.uuid().optional().catch(undefined),
})
export type RunsSearch = z.infer<typeof RunsSearch>

import { getLabComparison, LabComparisonId } from '@conexus/contracts'
import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { hubQuery } from '../../../lib/hub.ts'
import { readLabMastra } from '../../../lib/mastra.ts'

/** What the screen reads of an experiment Mastra lists. */
const Listed = z.object({
  experiments: z.array(z.object({ comparisonId: LabComparisonId, createdAt: z.coerce.date() })),
})

/**
 * The comparisons, newest first. A comparison is two experiments of Mastra's; its current version's
 * one stands for it.
 */
export const comparisonsQuery = queryOptions({
  queryKey: ['listExperiments', { variantId: 'current' }],
  queryFn: async ({ signal }) => {
    const listed = await readLabMastra(signal, (client) =>
      client.listExperiments({ variantId: 'current', perPage: 100 }),
    )
    return Listed.parse(listed).experiments.toSorted(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    )
  },
})

/** How often a running comparison is read again. */
const WHILE_RUNNING = 3_000

export function comparisonQuery(comparisonId: LabComparisonId) {
  return queryOptions({
    ...hubQuery(getLabComparison, { params: { comparisonId } }),
    refetchInterval: (query) => (query.state.data?.state === 'running' ? WHILE_RUNNING : false),
  })
}

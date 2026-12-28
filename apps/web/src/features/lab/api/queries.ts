import { getLabComparison, ItemIdSchema, LabComparisonId, LabDraft } from '@conexus/contracts'
import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { hubQuery } from '../../../lib/hub.ts'
import { readLabMastra } from '../../../lib/mastra.ts'

/** What the screen reads of an experiment Mastra lists: the draft is what the Lab keeps on it. */
const Listed = z.object({
  experiments: z.array(
    z.object({
      comparisonId: LabComparisonId,
      createdAt: z.coerce.date(),
      metadata: z.object({ lab: z.object({ draft: LabDraft }).optional() }).optional(),
    }),
  ),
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
    return Listed.parse(listed)
      .experiments.map(({ comparisonId, createdAt, metadata }) => ({
        ...{ comparisonId, createdAt },
        draft: metadata?.lab?.draft,
      }))
      .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  },
})

const Sets = z.object({ datasets: z.array(z.object({ id: z.string() })) })
const Items = z.object({
  pagination: z.object({ total: z.number().int() }),
  items: z.array(z.object({ externalId: ItemIdSchema, input: z.string() })),
})

export type Question = { itemId: z.infer<typeof ItemIdSchema>; asked: string }

/** The set of questions the Lab holds, in its own order. None before the first seed. */
export const questionSetQuery = queryOptions({
  queryKey: ['listDatasets'],
  queryFn: async ({ signal }) => {
    const [set] = Sets.parse(
      await readLabMastra(signal, (client) => client.listDatasets()),
    ).datasets
    if (!set) return null
    const held = Items.parse(
      await readLabMastra(signal, (client) => client.listDatasetItems(set.id, { perPage: 100 })),
    )
    const items: Question[] = held.items
      .toSorted((a, b) => a.externalId.localeCompare(b.externalId))
      .map((item) => ({ itemId: item.externalId, asked: item.input }))
    return { questions: held.pagination.total, items }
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

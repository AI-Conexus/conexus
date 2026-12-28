import { Gold, getLabComparison, ItemIdSchema, LabComparisonId, LabDraft } from '@conexus/contracts'
import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { hubQuery } from '../../../lib/hub.ts'
import type { LabMastra } from '../../../lib/mastra.ts'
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
const Items = z.object({ pagination: z.object({ total: z.number().int() }) })

/** The set of questions the Lab holds: and how many it asks. None before the first seed. */
export const questionSetQuery = queryOptions({
  queryKey: ['listDatasets'],
  queryFn: async ({ signal }) => {
    const [set] = Sets.parse(
      await readLabMastra(signal, (client) => client.listDatasets()),
    ).datasets
    if (!set) return null
    const items = await readLabMastra(signal, (client) =>
      client.listDatasetItems(set.id, { perPage: 1 }),
    )
    return { id: set.id, questions: Items.parse(items).pagination.total }
  },
})

const QuestionItems = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      externalId: ItemIdSchema,
      input: z.string(),
      groundTruth: z.object({ gold: Gold }),
    }),
  ),
})

/** A version's stored answers. `output` is what the runner read from the agent's turn. */
const Results = z.object({
  results: z.array(
    z.object({
      itemId: z.string(),
      output: z.object({ via: z.string(), text: z.string().optional() }).nullable().catch(null),
    }),
  ),
})

/** One question of a finished comparison: what it expects, and what each version answered. */
export type Question = {
  itemId: string
  number: number
  asked: string
  expected: Gold
  current: string | undefined
  draft: string | undefined
}

function answersIn(held: unknown): Map<string, string | undefined> {
  return new Map(Results.parse(held).results.map((row) => [row.itemId, row.output?.text]))
}

/** The questions of a comparison with both versions' answers, in the set's order. */
export function questionsQuery(comparisonId: LabComparisonId) {
  return queryOptions({
    queryKey: ['listDatasetExperimentResults', comparisonId],
    queryFn: async ({ client: queries, signal }): Promise<Question[]> => {
      const set = await queries.query(questionSetQuery)
      if (!set) return []
      function read(from: (client: LabMastra) => Promise<unknown>) {
        return readLabMastra(signal, from)
      }
      const [items, current, draft] = await Promise.all([
        read((client) => client.listDatasetItems(set.id, { perPage: 100 })),
        read(resultsOf(set.id, `${comparisonId}.current`)),
        read(resultsOf(set.id, `${comparisonId}.draft`)),
      ])
      const said = { current: answersIn(current), draft: answersIn(draft) }
      return QuestionItems.parse(items)
        .items.toSorted((a, b) => a.externalId.localeCompare(b.externalId))
        .map((item, at) => ({
          ...{ itemId: item.externalId, number: at + 1, asked: item.input },
          expected: item.groundTruth.gold,
          current: said.current.get(item.id),
          draft: said.draft.get(item.id),
        }))
    },
  })
}

function resultsOf(setId: string, experimentId: string) {
  return (client: LabMastra) =>
    client.listDatasetExperimentResults(setId, experimentId, { perPage: 100 })
}

/** How often a running comparison is read again. */
const WHILE_RUNNING = 3_000

export function comparisonQuery(comparisonId: LabComparisonId) {
  return queryOptions({
    ...hubQuery(getLabComparison, { params: { comparisonId } }),
    refetchInterval: (query) => (query.state.data?.state === 'running' ? WHILE_RUNNING : false),
  })
}

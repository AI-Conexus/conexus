import type { LabComparisonId, LabDatasetId } from '@conexus/contracts'
import { LabDecision, LabDraft, ModelId } from '@conexus/contracts'
import type { ComparisonReport } from '@conexus/evals'
import type { Mastra } from '@mastra/core/mastra'
import { z } from 'zod'

/** The two versions a comparison asks, by the id each takes in its experiment. */
export const LabVariant = z.enum(['current', 'draft'])
export type LabVariant = z.infer<typeof LabVariant>
export const VARIANTS = LabVariant.options

export function experimentIdOf(comparisonId: LabComparisonId, variant: LabVariant): string {
  return `${comparisonId}.${variant}`
}

/** What a comparison is made of, kept on both of its experiments from the moment they open. */
export const LabAsked = z.object({
  fingerprint: z.string(),
  draft: LabDraft,
  models: z.object({ current: ModelId, draft: ModelId }),
  maximumUsd: z.number(),
})
export type LabAsked = z.infer<typeof LabAsked>

/** How a comparison ended; absent while it runs, and after a restart in the middle. */
export type LabOutcome =
  | { kind: 'maximum' }
  | { kind: 'failed' }
  | { kind: 'report'; report: ComparisonReport }

const Metadata = z.looseObject({
  lab: LabAsked.optional(),
  // Written by this module only, from the runner's own report.
  outcome: z.custom<LabOutcome>().optional(),
  // The draft is not copied: `lab` holds it.
  decision: LabDecision.omit({ draft: true }).optional(),
})
export type LabMetadata = z.infer<typeof Metadata>

export function metadataOf(experiment: { metadata?: unknown }): LabMetadata {
  return Metadata.parse(experiment.metadata ?? {})
}

async function datasetOf(mastra: Mastra, id: LabDatasetId) {
  return mastra.datasets.get({ id })
}

/** The experiments of one comparison; none when nothing was asked under this id. */
export async function experimentsOf(
  mastra: Mastra,
  datasetId: LabDatasetId,
  comparisonId: LabComparisonId,
) {
  const dataset = await datasetOf(mastra, datasetId)
  const { experiments } = await dataset.listExperiments({ comparisonId, perPage: VARIANTS.length })
  return experiments
}

/** The results stored so far, over both versions. */
export async function answeredSoFar(
  mastra: Mastra,
  datasetId: LabDatasetId,
  comparisonId: LabComparisonId,
) {
  const dataset = await datasetOf(mastra, datasetId)
  let answered = 0
  for (const experiment of await experimentsOf(mastra, datasetId, comparisonId)) {
    const { pagination } = await dataset.listExperimentResults({
      experimentId: experiment.id,
      perPage: 1,
    })
    answered += pagination.total
  }
  return answered
}

/**
 * The outcome and the decision go on the baseline's experiment. `@mastra/pg` 1.41.1 replaces the whole `metadata` on update, so this
 * module is its one writer and merges what is held.
 */
export async function writeMetadata(
  mastra: Mastra,
  datasetId: LabDatasetId,
  comparisonId: LabComparisonId,
  change: Pick<LabMetadata, 'outcome' | 'decision'>,
): Promise<boolean> {
  const dataset = await datasetOf(mastra, datasetId)
  const experimentId = experimentIdOf(comparisonId, 'current')
  const held = await dataset.getExperiment({ experimentId })
  if (!held) return false
  await dataset.updateExperiment({ experimentId, metadata: { ...metadataOf(held), ...change } })
  return true
}

/**
 * The mean measured cost of one question per model, over the comparisons that finished. A model no
 * comparison priced has none.
 */
export async function measuredPrices(mastra: Mastra, datasetId: LabDatasetId) {
  const dataset = await datasetOf(mastra, datasetId)
  const { experiments } = await dataset.listExperiments({ perPage: 200 })
  const sums = new Map<ModelId, { usd: number; questions: number }>()
  for (const experiment of experiments) {
    const { lab, outcome } = metadataOf(experiment)
    if (!lab || outcome?.kind !== 'report') continue
    for (const variant of outcome.report.arms) {
      const named = LabVariant.safeParse(variant.arm)
      if (!named.success || variant.costUsd === null || variant.answered === 0) continue
      const model = lab.models[named.data]
      const held = sums.get(model) ?? { usd: 0, questions: 0 }
      sums.set(model, {
        usd: held.usd + variant.costUsd,
        questions: held.questions + variant.answered,
      })
    }
  }
  return new Map([...sums].map(([model, held]) => [model, held.usd / held.questions]))
}

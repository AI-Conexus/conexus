import type { LabComparisonId, LabScored } from '@conexus/contracts'
import { ItemIdSchema } from '@conexus/contracts'
import { mastraCost } from '@conexus/evals'
import type { Mastra } from '@mastra/core/mastra'
import { experimentsOf, LabVariant, VARIANTS } from './experiments.ts'
import type { LabQuestions } from './questions.ts'

function outcomeOf(failed: boolean, scores: Map<string, number>): LabScored['outcome'] | undefined {
  if (failed) return 'error'
  const right = scores.get('acerto')
  if (right === undefined) return undefined
  if (right === 1) return 'right'
  return scores.get('tentou') === 0 ? 'not_attempted' : 'wrong'
}

/** Read from the results, scores and traces Mastra holds; the runner asks the file's questions in order. */
export async function progressOf(mastra: Mastra, set: LabQuestions, id: LabComparisonId) {
  const dataset = await mastra.datasets.get({ id: set.id })
  const listed = await dataset.listItems({ page: 0, perPage: set.file.items.length })
  const rows = Array.isArray(listed) ? listed : listed.items
  const names = new Map(rows.map((row) => [row.id, row.externalId]))
  const scoreStore = await mastra.getStorage()?.getStore('scores')
  const experiments = await experimentsOf(mastra, set.id, id)
  const scored: LabScored[] = []
  const traceIds: string[] = []
  const stored = new Map<string, number>()
  for (const experiment of experiments) {
    const version = LabVariant.parse(experiment.id.split('.').at(-1))
    const { results } = await dataset.listExperimentResults({
      ...{ experimentId: experiment.id, perPage: set.file.items.length },
    })
    const held = await scoreStore?.listScoresByRunId({
      ...{ runId: experiment.id, pagination: { page: 0, perPage: false } },
    })
    for (const result of results) {
      const itemId = ItemIdSchema.parse(names.get(result.itemId))
      const own = held?.scores.filter((score) => score.entityId === result.itemId) ?? []
      const scores = new Map(own.map((score) => [score.scorerId, score.score]))
      const outcome = outcomeOf(result.error !== null, scores)
      if (outcome) scored.push({ itemId, version, outcome })
      if (result.traceId) traceIds.push(result.traceId)
      stored.set(itemId, (stored.get(itemId) ?? 0) + 1)
    }
  }
  const next = set.file.items.find((item) => (stored.get(item.externalId) ?? 0) < VARIANTS.length)
  return {
    answered: [...stored.values()].reduce((sum, count) => sum + count, 0),
    scored,
    costUsd: traceIds.length === 0 ? null : await mastraCost(mastra)({ traceIds }),
    asking:
      experiments.length === VARIANTS.length && next ? ItemIdSchema.parse(next.externalId) : null,
  }
}

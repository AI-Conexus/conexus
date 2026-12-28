import type { LabComparison, LabComparisonId, LabScore } from '@conexus/contracts'
import { LabScore as LabScoreSchema } from '@conexus/contracts'
import type { RoundReport } from '@conexus/evals'
import type { Mastra } from '@mastra/core/mastra'
import { Failure } from '../../../../infra/failure.ts'
import type { Comparisons } from './comparisons.ts'
import { ARMS, answeredSoFar, experimentsOf, metadataOf } from './experiments.ts'
import type { LabQuestions } from './questions.ts'
import { labQuestions } from './questions.ts'

function scoreOf(report: Extract<RoundReport, { kind: 'valid' }>, arm: string): LabScore {
  const own = report.arms.find((each) => each.arm === arm)
  return LabScoreSchema.parse({
    ...own,
    wrong: report.failures
      .filter((failure) => failure.arm === arm)
      .map(({ externalId, traceId, outcome }) => ({ itemId: externalId, traceId, outcome })),
  })
}

function reportOf(report: RoundReport, questions: number): LabComparison {
  if (report.kind === 'invalid') {
    const providerErrors = Math.max(...report.arms.map((arm) => arm.providerErrors))
    return { state: 'invalid', providerErrors, questions }
  }
  const [pair] = report.pairs
  // A round that scored nothing has nothing to compare.
  if (!pair || report.arms.every((arm) => arm.answered === 0)) {
    return { state: 'failed', code: 'RUN_FAILED' }
  }
  const { arm: _arm, baseline: _baseline, ...stats } = pair
  return {
    state: 'finished',
    baseline: scoreOf(report, 'current'),
    candidate: scoreOf(report, 'draft'),
    pair: stats,
    decision: null,
  }
}

/** What a comparison is now: running, or how it ended. One no job runs and no outcome closed was interrupted. */
export async function readComparison(
  mastra: Mastra,
  comparisons: Comparisons,
  id: LabComparisonId,
): Promise<LabComparison> {
  const set: LabQuestions = await labQuestions()
  const total = set.file.items.length * ARMS.length
  if (comparisons.running() === id) {
    return { state: 'running', answered: await answeredSoFar(mastra, set.id, id), total }
  }
  const refused = comparisons.failures.get(id)
  if (refused) return { state: 'failed', code: refused }
  const experiments = await experimentsOf(mastra, set.id, id)
  const baseline = experiments.find((each) => each.id.endsWith('.current'))
  if (!baseline) throw new Failure('NOT_FOUND')
  const { outcome } = metadataOf(baseline)
  if (outcome?.kind === 'report') return reportOf(outcome.report, set.file.items.length)
  if (outcome?.kind === 'failed') return { state: 'failed', code: 'RUN_FAILED' }
  return {
    state: 'stopped',
    why: outcome?.kind === 'maximum' ? 'maximum' : 'interrupted',
    answered: await answeredSoFar(mastra, set.id, id),
    total,
  }
}

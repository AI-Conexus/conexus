import type { LabComparison, LabComparisonId, LabFailureCode, LabScore } from '@conexus/contracts'
import { LabScore as LabScoreSchema } from '@conexus/contracts'
import type { ComparisonReport } from '@conexus/evals'
import type { Mastra } from '@mastra/core/mastra'
import { Failure } from '../../../../infra/failure.ts'
import type { Comparisons } from './comparisons.ts'
import { experimentsOf, metadataOf, VARIANTS } from './experiments.ts'
import { progressOf } from './progress.ts'
import type { LabQuestions } from './questions.ts'
import { labQuestions } from './questions.ts'

function scoreOf(report: Extract<ComparisonReport, { kind: 'valid' }>, variant: string): LabScore {
  const own = report.arms.find((each) => each.arm === variant)
  // A report stored before the split holds no analyses.
  const analyses = own?.analyses ?? { correct: 0, answered: 0 }
  const numbers = own && {
    correct: own.correct - analyses.correct,
    answered: own.answered - analyses.answered,
  }
  return LabScoreSchema.parse({
    ...own,
    ...{ numbers, analyses },
    wrong: report.failures
      .filter((failure) => failure.arm === variant)
      .map(({ externalId, traceId, outcome }) => ({ itemId: externalId, traceId, outcome })),
  })
}

function reportOf(report: ComparisonReport, questions: number): LabComparison {
  if (report.kind === 'invalid') {
    const providerErrors = Math.max(...report.arms.map((variant) => variant.providerErrors))
    return { state: 'invalid', providerErrors, questions }
  }
  const [pair] = report.pairs
  // A comparison that scored nothing has nothing to compare.
  if (!pair || report.arms.every((variant) => variant.answered === 0)) {
    return { state: 'failed', code: 'RUN_FAILED', costUsd: null }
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
  const total = set.file.items.length * VARIANTS.length
  if (comparisons.running() === id) {
    return { state: 'running', total, ...(await progressOf(mastra, set, id)) }
  }
  async function failed(code: LabFailureCode): Promise<LabComparison> {
    return { state: 'failed', code, costUsd: (await progressOf(mastra, set, id)).costUsd }
  }
  const refused = comparisons.failures.get(id)
  if (refused) return failed(refused)
  const experiments = await experimentsOf(mastra, set.id, id)
  const baseline = experiments.find((each) => each.id.endsWith('.current'))
  if (!baseline) throw new Failure('NOT_FOUND')
  const { lab, outcome, decision } = metadataOf(baseline)
  if (outcome?.kind === 'report') {
    const report = reportOf(outcome.report, set.file.items.length)
    if (report.state === 'failed') return failed(report.code)
    if (report.state !== 'finished' || !decision || !lab) return report
    return { ...report, decision: { ...decision, draft: lab.draft } }
  }
  if (outcome?.kind === 'failed') return failed('RUN_FAILED')
  const { asking: _asking, ...progress } = await progressOf(mastra, set, id)
  const why = outcome?.kind === 'maximum' ? 'maximum' : 'interrupted'
  return { state: 'stopped', why, total, ...progress }
}

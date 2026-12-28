import type { Mastra } from '@mastra/core/mastra'
import type {
  Comparison,
  ComparisonReport,
  Failure,
  PairReport,
  VariantReport,
} from './comparison-types.ts'
import type { EvalItem } from './dataset.ts'
import { must } from './must.ts'
import type { VariantMarks } from './stats.ts'
import { pairedDifference, passK, tally, wilson95 } from './stats.ts'
import type { Target } from './targets.ts'

const INVALID_ABOVE = 0.05

export function experimentIdsOf(comparison: Comparison): string[] {
  return [...comparison.experiments.values()]
}

function sum(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null)
  return present.length === 0 ? null : present.reduce((total, value) => total + value, 0)
}

function variantReportOf(comparison: Comparison, variant: Target): VariantReport {
  const own = must(comparison.marks.get(variant.id), `marks of ${variant.id}`)
  const { answered, correct } = tally(own)
  const analyses: string[] = comparison.args.dataset.file.items
    .filter((item) => item.groundTruth.gold.kind === 'analysis')
    .map((item) => item.externalId)
  const codes = must(comparison.providerCodes.get(variant.id), `provider codes of ${variant.id}`)
  const costUsd = sum(comparison.costs.get(variant.id) ?? [])
  return {
    arm: variant.id,
    answered,
    correct,
    analyses: tally(new Map([...own].filter(([id]) => analyses.includes(id)))),
    notAttempted: comparison.notAttempted.get(variant.id) ?? 0,
    wilson95: wilson95(correct, answered),
    providerErrors: Object.values(codes).reduce((total, count) => total + count, 0),
    providerErrorCodes: codes,
    harnessErrors: comparison.harnessErrors.get(variant.id) ?? 0,
    passK: comparison.args.attempts > 1 ? passK(own, comparison.args.attempts) : null,
    costUsd,
    costPerCorrectUsd: costUsd !== null && correct > 0 ? costUsd / correct : null,
  }
}

function pairsOver(comparison: Comparison, keep: (item: EvalItem) => boolean): PairReport[] {
  const byId = new Map<string, EvalItem>(
    comparison.args.dataset.file.items.map((item) => [item.externalId, item]),
  )
  function subset(own: VariantMarks): VariantMarks {
    return new Map([...own].filter(([id]) => keep(must(byId.get(id), `item ${id}`))))
  }
  const { baseline } = comparison.args
  const base = subset(must(comparison.marks.get(baseline), `marks of ${baseline}`))
  return comparison.args.variants
    .filter((variant) => variant.id !== baseline)
    .map((variant) => ({
      arm: variant.id,
      baseline,
      ...pairedDifference(
        subset(must(comparison.marks.get(variant.id), `marks of ${variant.id}`)),
        base,
      ),
    }))
}

function groupedPairs(
  comparison: Comparison,
  read: (item: EvalItem) => string,
): Record<string, PairReport[]> {
  const out: Record<string, PairReport[]> = {}
  for (const key of new Set(comparison.args.dataset.file.items.map(read))) {
    out[key] = pairsOver(comparison, (item) => read(item) === key)
  }
  return out
}

function trapsHit(failures: readonly Failure[]) {
  const counts = new Map<string, { description: string; count: number }>()
  for (const failure of failures) {
    if (failure.trapId === null) continue
    const held = counts.get(failure.trapId) ?? { description: failure.description ?? '', count: 0 }
    held.count += 1
    counts.set(failure.trapId, held)
  }
  return [...counts].map(([trapId, held]) => ({ trapId, ...held }))
}

export async function buildReport(comparison: Comparison): Promise<ComparisonReport> {
  const { args } = comparison
  const asked = args.dataset.file.items.length * args.attempts
  const variants = args.variants.map((variant) => variantReportOf(comparison, variant))
  if (variants.some((report) => report.providerErrors / asked > INVALID_ABOVE)) {
    return {
      kind: 'invalid',
      reason: 'ROUND_INVALID_PROVIDER_ERRORS',
      arms: variants,
      experimentIds: experimentIdsOf(comparison),
    }
  }
  return {
    kind: 'valid',
    arms: variants,
    pairs: pairsOver(comparison, () => true),
    byBand: groupedPairs(comparison, (item) => item.metadata.band),
    byDomain: groupedPairs(comparison, (item) => item.metadata.domain),
    bySource: groupedPairs(comparison, (item) => item.metadata.source),
    heldOut: pairsOver(comparison, (item) => item.metadata.heldOut),
    byTrap: trapsHit(comparison.failures),
    failures: comparison.failures.map(({ description: _description, ...row }) => row),
    experimentIds: experimentIdsOf(comparison),
    warnings: await scoresMissing(args.mastra, comparison.expectedScores),
  }
}

/** The score writes of Mastra are best-effort: check that every score the comparison sent is in the store. */
export async function scoresMissing(
  mastra: Mastra,
  expected: Map<string, number>,
): Promise<string[]> {
  const store = await mastra.getStorage()?.getStore('scores')
  if (!store) return []
  const lines: string[] = []
  for (const [experimentId, want] of expected) {
    const { scores } = await store.listScoresByRunId({
      runId: experimentId,
      pagination: { page: 0, perPage: false },
    })
    if (scores.length < want)
      lines.push(`SCORES_NOT_STORED ${experimentId} sent=${want} stored=${scores.length}`)
  }
  return lines
}

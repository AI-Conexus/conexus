import type { Mastra } from '@mastra/core/mastra'
import type { EvalItem } from './dataset.ts'
import { must } from './must.ts'
import type { ArmReport, Failure, PairReport, Round, RoundReport } from './round-types.ts'
import type { ArmMarks } from './stats.ts'
import { pairedDifference, passK, tally, wilson95 } from './stats.ts'
import type { Target } from './targets.ts'

const INVALID_ABOVE = 0.05

export function experimentIdsOf(round: Round): string[] {
  return [...round.experiments.values()]
}

function sum(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null)
  return present.length === 0 ? null : present.reduce((total, value) => total + value, 0)
}

function armReportOf(round: Round, arm: Target): ArmReport {
  const own = must(round.marks.get(arm.id), `marks of ${arm.id}`)
  const { answered, correct } = tally(own)
  const codes = must(round.providerCodes.get(arm.id), `provider codes of ${arm.id}`)
  const costUsd = sum(round.costs.get(arm.id) ?? [])
  return {
    arm: arm.id,
    answered,
    correct,
    notAttempted: round.notAttempted.get(arm.id) ?? 0,
    wilson95: wilson95(correct, answered),
    providerErrors: Object.values(codes).reduce((total, count) => total + count, 0),
    providerErrorCodes: codes,
    harnessErrors: round.harnessErrors.get(arm.id) ?? 0,
    passK: round.args.attempts > 1 ? passK(own, round.args.attempts) : null,
    costUsd,
    costPerCorrectUsd: costUsd !== null && correct > 0 ? costUsd / correct : null,
  }
}

function pairsOver(round: Round, keep: (item: EvalItem) => boolean): PairReport[] {
  const byId = new Map<string, EvalItem>(
    round.args.dataset.file.items.map((item) => [item.externalId, item]),
  )
  function subset(own: ArmMarks): ArmMarks {
    return new Map([...own].filter(([id]) => keep(must(byId.get(id), `item ${id}`))))
  }
  const { baseline } = round.args
  const base = subset(must(round.marks.get(baseline), `marks of ${baseline}`))
  return round.args.arms
    .filter((arm) => arm.id !== baseline)
    .map((arm) => ({
      arm: arm.id,
      baseline,
      ...pairedDifference(subset(must(round.marks.get(arm.id), `marks of ${arm.id}`)), base),
    }))
}

function groupedPairs(
  round: Round,
  read: (item: EvalItem) => string,
): Record<string, PairReport[]> {
  const out: Record<string, PairReport[]> = {}
  for (const key of new Set(round.args.dataset.file.items.map(read))) {
    out[key] = pairsOver(round, (item) => read(item) === key)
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

export async function buildReport(round: Round): Promise<RoundReport> {
  const { args } = round
  const asked = args.dataset.file.items.length * args.attempts
  const arms = args.arms.map((arm) => armReportOf(round, arm))
  if (arms.some((report) => report.providerErrors / asked > INVALID_ABOVE)) {
    return {
      kind: 'invalid',
      reason: 'ROUND_INVALID_PROVIDER_ERRORS',
      arms,
      experimentIds: experimentIdsOf(round),
    }
  }
  return {
    kind: 'valid',
    arms,
    pairs: pairsOver(round, () => true),
    byBand: groupedPairs(round, (item) => item.metadata.band),
    byDomain: groupedPairs(round, (item) => item.metadata.domain),
    bySource: groupedPairs(round, (item) => item.metadata.source),
    heldOut: pairsOver(round, (item) => item.metadata.heldOut),
    byTrap: trapsHit(round.failures),
    failures: round.failures.map(({ description: _description, ...row }) => row),
    experimentIds: experimentIdsOf(round),
    warnings: await scoresMissing(args.mastra, round.expectedScores),
  }
}

/** The score writes of Mastra are best-effort: check that every score the round sent is in the store. */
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

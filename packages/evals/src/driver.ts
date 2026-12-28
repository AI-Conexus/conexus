import type { Mastra } from '@mastra/core/mastra'
import { checks } from '@mastra/evals/checks'
import { buildReport, experimentIdsOf, scoresMissing } from './comparison-report.ts'
import { priceJudgeCall, priceTurn, storeAnswered, storeUnanswered } from './comparison-store.ts'
import type { Comparison, ComparisonArgs, ComparisonReport, Dataset } from './comparison-types.ts'
import { ComparisonRefused } from './comparison-types.ts'
import type { EvalItem } from './dataset.ts'
import { estimateComparison } from './estimate.ts'
import type { JudgeAsk } from './judge.ts'
import { judgeFingerprint, judgesOn } from './judge.ts'
import { calibrationHolds } from './judge-calibration.ts'
import { must } from './must.ts'
import { acertoScorer, armadilhaScorer, judgeAskOf, tentouScorer } from './scorers.ts'
import type { Target } from './targets.ts'
import { REPEATS_AFTER_PROVIDER_ERROR } from './targets.ts'

export type {
  ComparisonArgs,
  ComparisonRefusal,
  ComparisonReport,
  FailureRow,
  PairReport,
  VariantReport,
} from './comparison-types.ts'
export { ComparisonRefused }

const MAX_TOOL_CALLS = 20

/**
 * `estimatedCost` of a turn, summed over the models it used; null when no model priced it. A turn whose call threw
 * has no trace id, so its conversation is the filter: each turn has a conversation of its own.
 */
export function mastraCost(mastra: Mastra) {
  return async (of: { traceId: string | null; threadId: string } | { traceIds: string[] }) => {
    // The default exporter holds metrics for a few seconds; read before it writes and every cost is null.
    await mastra.observability.getDefaultInstance()?.flush()
    const store = await mastra.getStorage()?.getStore('observability')
    if (!store) return null
    const { groups } = await store.getMetricBreakdown({
      name: ['mastra_model_total_input_tokens', 'mastra_model_total_output_tokens'],
      groupBy: ['model'],
      aggregation: 'sum',
      filters:
        'traceIds' in of
          ? of
          : of.traceId === null
            ? { threadId: of.threadId }
            : { traceIds: [of.traceId] },
    })
    const priced = groups.flatMap((group) =>
      typeof group.estimatedCost === 'number' ? [group.estimatedCost] : [],
    )
    return priced.length === 0 ? null : priced.reduce((sum, value) => sum + value, 0)
  }
}

/** A shuffle fixed by the set's name, so a comparison that is run again asks in the same order. */
function shuffled<T extends object>(values: readonly T[], seed: string): T[] {
  let state = [...seed].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0, 7)
  function next(): number {
    state = (Math.imul(state, 1103515245) + 12345) | 0
    return (state >>> 0) / 2 ** 32
  }
  const out = [...values]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [must(out[j]), must(out[i])]
  }
  return out
}

async function mastraItemIds(dataset: Dataset): Promise<Map<string, string>> {
  const listed = await dataset.listItems({ page: 0, perPage: 100000 })
  const rows = Array.isArray(listed) ? listed : listed.items
  return new Map(rows.flatMap((row) => (row.externalId ? [[row.externalId, row.id] as const] : [])))
}

function refuseUncheckedGold(args: ComparisonArgs): void {
  const { file, receipts, digest } = args.dataset
  for (const lake of new Set(file.items.map((item) => item.metadata.lake))) {
    const held = receipts.some(
      (receipt) =>
        receipt.lake === lake &&
        receipt.datasetDigest === digest &&
        receipt.mismatches.length === 0,
    )
    if (!held) throw new ComparisonRefused('GOLD_NOT_CHECKED_ON_LAKE', lake)
  }
}

/** The judge must be calibrated for every question the set asks it, on the set as marked now. */
function refuseUncalibratedJudge(args: ComparisonArgs, asks: readonly JudgeAsk[]): void {
  const judge = judgeFingerprint(args.judgeModel)
  const gate = args.calibrationSet
  if (asks.length > 0 && !(gate && calibrationHolds(args.judgeCalibration, judge, asks, gate))) {
    throw new ComparisonRefused('JUDGE_NOT_CALIBRATED', `${judge} on ${asks.join(',')}`)
  }
}

function refuseBadMoney(args: ComparisonArgs, judged: number): void {
  const money = [args.ceilingUsd, args.perQuestionUsd, ...(judged > 0 ? [args.perJudgeUsd] : [])]
  function isMoney(value: number | undefined): boolean {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
  }
  if (!money.every(isMoney) || args.ceilingUsd <= 0) {
    throw new ComparisonRefused(
      'BUDGET_NOT_A_NUMBER',
      `ceiling=${args.ceilingUsd} per-question=${args.perQuestionUsd} per-judge=${args.perJudgeUsd}`,
    )
  }
}

/** The estimate counts the variant turns and the judge calls, and must fit under the ceiling. */
function refuseOverCeiling(args: ComparisonArgs, log: (line: string) => void): void {
  const { usd: estimate } = estimateComparison({
    items: args.dataset.file.items,
    variants: args.variants.map((variant) => ({
      perQuestionUsd: variant.perQuestionUsd ?? args.perQuestionUsd,
    })),
    attempts: args.attempts,
    perJudgeUsd: args.perJudgeUsd,
  })
  log(`ESTIMATE usd=${estimate.toFixed(2)} ceiling=${args.ceilingUsd.toFixed(2)}`)
  if (estimate > args.ceilingUsd) {
    throw new ComparisonRefused(
      'BUDGET_ESTIMATE_OVER_CEILING',
      `${estimate.toFixed(2)} > ${args.ceilingUsd.toFixed(2)}`,
    )
  }
}

/** The refusals that come before any question is asked. */
async function preflight(args: ComparisonArgs, log: (line: string) => void): Promise<void> {
  if (!args.variants.some((variant) => variant.id === args.baseline)) {
    throw new ComparisonRefused('BASELINE_NOT_AN_ARM', args.baseline)
  }
  const asked = args.dataset.file.items.flatMap((item) => judgeAskOf(item.groundTruth.gold) ?? [])
  refuseBadMoney(args, asked.length)
  refuseUncheckedGold(args)
  refuseUncalibratedJudge(args, [...new Set(asked)])
  refuseOverCeiling(args, log)
  for (const variant of args.variants) {
    const state = await variant.ready?.()
    if (state && !state.ready) throw new ComparisonRefused(state.code, variant.id)
  }
}

/** One experiment per variant and repetition, grouped so the Studio shows them side by side. */
async function openExperiments(
  args: ComparisonArgs,
  dataset: Dataset,
): Promise<Map<string, string>> {
  const { file, digest } = args.dataset
  const experiments = new Map<string, string>()
  for (const variant of args.variants) {
    for (let trial = 0; trial < args.attempts; trial += 1) {
      const id = args.experimentIdOf?.(variant.id, trial)
      const created = await dataset.createExperiment({
        ...(id === undefined ? {} : { id }),
        name: `${args.experimentSetId}.${variant.id}.t${trial}`,
        version: args.dataset.version,
        provenance: args.provenance,
        grouping: {
          experimentSetId: args.experimentSetId,
          comparisonId: args.experimentSetId,
          variantId: variant.id,
          trialIndex: trial,
        },
        metadata: {
          ...args.metadata,
          dataset: file.name,
          datasetVersion: file.version,
          digest,
          baseline: args.baseline,
        },
      })
      experiments.set(`${variant.id}|${trial}`, created.experimentId)
    }
  }
  return experiments
}

async function startComparison(
  args: ComparisonArgs,
  log: (line: string) => void,
): Promise<Comparison> {
  const dataset = await args.mastra.datasets.get({ id: args.dataset.id })
  const ids = args.variants.map((variant) => variant.id)
  const judges = judgesOn(args.judgeModel)
  const comparison: Comparison = {
    args,
    log,
    dataset,
    itemIds: await mastraItemIds(dataset),
    experiments: await openExperiments(args, dataset),
    scorers: [
      acertoScorer(judges, (call) => priceJudgeCall(comparison, call, args.perJudgeUsd)),
      armadilhaScorer,
      tentouScorer,
      checks.noToolErrors(),
      checks.maxToolCalls(args.maxToolCalls ?? MAX_TOOL_CALLS),
      ...(args.extraScorers ?? []),
    ],
    judges,
    costOf: args.cost ?? mastraCost(args.mastra),
    marks: new Map(ids.map((id) => [id, new Map()])),
    providerCodes: new Map(ids.map((id) => [id, {}])),
    harnessErrors: new Map(ids.map((id) => [id, 0])),
    notAttempted: new Map(ids.map((id) => [id, 0])),
    costs: new Map(ids.map((id) => [id, []])),
    failures: [],
    expectedScores: new Map(),
    spent: 0,
  }
  return comparison
}

/**
 * One comparison: every question to every variant, each question in a new conversation and for a new person, the answers
 * scored by code, the results stored in Mastra as experiments grouped by variant and repetition, and the report.
 *
 * The statistics are ours (`stats.ts`); the score is the scorers'; the cost is only what the trace says.
 */
export async function compareVariants(args: ComparisonArgs): Promise<ComparisonReport> {
  const log = args.log ?? ((line: string) => console.log(line))
  await preflight(args, log)
  const comparison = await startComparison(args, log)
  const stopped = await askEverything(comparison)
  for (const experimentId of experimentIdsOf(comparison)) {
    await comparison.dataset.finalizeExperiment({ experimentId })
  }
  for (const line of await scoresMissing(args.mastra, comparison.expectedScores)) log(line)
  if (stopped) {
    log(`BUDGET_REACHED usd=${comparison.spent.toFixed(4)}`)
    throw new ComparisonRefused(
      'BUDGET_REACHED',
      comparison.spent.toFixed(4),
      experimentIdsOf(comparison),
      comparison.spent,
    )
  }
  return buildReport(comparison)
}

/** Asks in the order the set's name fixes; returns true when the ceiling stopped the comparison. */
async function askEverything(comparison: Comparison): Promise<boolean> {
  const { args } = comparison
  for (const item of args.dataset.file.items) {
    for (const variant of shuffled(args.variants, `${args.experimentSetId}.${item.externalId}`)) {
      for (let attempt = 0; attempt < args.attempts; attempt += 1) {
        if (comparison.spent >= args.ceilingUsd) return true
        await askOne(comparison, item, variant, attempt)
      }
    }
  }
  return false
}

async function askOne(
  comparison: Comparison,
  item: EvalItem,
  variant: Target,
  attempt: number,
): Promise<void> {
  const { args, log } = comparison
  const startedAt = new Date()
  const turn = await askWithRepeats(comparison, variant, item, attempt)
  const where = {
    experimentId: must(comparison.experiments.get(`${variant.id}|${attempt}`), 'experiment'),
    itemId: must(comparison.itemIds.get(item.externalId), `Mastra item ${item.externalId}`),
    attempt: 0,
    input: item.input,
    groundTruth: item.groundTruth,
    startedAt,
  }
  if (turn.kind === 'answered') await storeAnswered(comparison, item, variant, attempt, turn, where)
  else await storeUnanswered(comparison, item, variant, turn, where)
  log(`ROUND ${args.experimentSetId} arm=${variant.id} t${attempt} ${item.externalId}`)
}

/**
 * One question to one variant, in a conversation and for a person that no other question has. A provider error is
 * asked again (twice at most) with a new conversation; the last one is the turn's outcome.
 */
async function askWithRepeats(
  comparison: Comparison,
  variant: Target,
  item: EvalItem,
  attempt: number,
) {
  const setId = comparison.args.experimentSetId
  for (let repeat = 0; ; repeat += 1) {
    const name = `${setId}.${variant.id}.${item.externalId}.a${attempt}.r${repeat}`
    const threadId = `thread.${name}`
    const turn = await variant.ask(item, { attempt, resourceId: `person.${name}`, threadId })
    await priceTurn(comparison, variant, turn, threadId)
    if (turn.kind !== 'provider_error') return turn
    comparison.log(`PROVIDER_ERROR ${turn.code} ${item.externalId}`)
    if (repeat >= REPEATS_AFTER_PROVIDER_ERROR) return turn
  }
}

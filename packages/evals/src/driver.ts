import type { MastraScorer } from '@mastra/core/evals'
import type { Mastra } from '@mastra/core/mastra'
import { readAnswer } from './answer.ts'
import type { DatasetFile, EvalItem, ItemId } from './dataset.ts'
import type { GoldCheckReceipt } from './gold-check.ts'
import { acertoScorer, armadilhaScorer, trapFallenInto } from './scorers.ts'
import {
  type ArmMarks,
  type Interval,
  type ItemMarks,
  type PairStats,
  pairedDifference,
  passK,
  tally,
  wilson95,
} from './stats.ts'
import type { ArmId, ProviderErrorCode, Target } from './targets.ts'

export type RoundRefusal =
  | 'BUDGET_ESTIMATE_OVER_CEILING'
  | 'BUDGET_REACHED'
  | 'GOLD_NOT_CHECKED_ON_LAKE'
  | 'LAKE_NOT_READY'
  | 'BASELINE_NOT_AN_ARM'

/** A round that did not start, or stopped. What already ran is in Mastra and named by `experimentIds`. */
export class RoundRefused extends Error {
  readonly code: RoundRefusal
  readonly experimentIds: string[]
  readonly spentUsd: number
  constructor(code: RoundRefusal, detail = '', experimentIds: string[] = [], spentUsd = 0) {
    super(detail ? `${code} ${detail}` : code)
    this.code = code
    this.experimentIds = experimentIds
    this.spentUsd = spentUsd
  }
}

export type ArmReport = {
  arm: ArmId
  answered: number
  correct: number
  wilson95: Interval
  providerErrors: number
  providerErrorCodes: Partial<Record<ProviderErrorCode, number>>
  harnessErrors: number
  passK: { k: number; allCorrect: number; of: number } | null
  costUsd: number | null
  costPerCorrectUsd: number | null
}
export type PairReport = PairStats & { arm: ArmId; baseline: ArmId }
export type FailureRow = {
  externalId: ItemId
  arm: ArmId
  attempt: number
  traceId: string | null
  trapId: string | null
  expectedPath: string[]
}
export type RoundReport =
  | {
      kind: 'valid'
      arms: ArmReport[]
      pairs: PairReport[]
      byBand: Record<string, PairReport[]>
      byDomain: Record<string, PairReport[]>
      bySource: Record<string, PairReport[]>
      heldOut: PairReport[]
      byTrap: { trapId: string; description: string; count: number }[]
      failures: FailureRow[]
      experimentIds: string[]
      warnings: string[]
    }
  | {
      kind: 'invalid'
      reason: 'ROUND_INVALID_PROVIDER_ERRORS'
      arms: ArmReport[]
      experimentIds: string[]
    }

export type RoundArgs = {
  mastra: Mastra
  dataset: {
    id: string
    version: number
    digest: string
    file: DatasetFile
    receipts: GoldCheckReceipt[]
  }
  arms: Target[]
  baseline: ArmId
  /** Repetitions of each question; 1 unless the founder asks for more. */
  attempts: number
  ceilingUsd: number
  /** What one question is expected to cost, from a small round's traces or the price list. */
  perQuestionUsd: number
  experimentSetId: string
  provenance: { source: 'ci' | 'local'; sourceId: string; sourceVersion: string }
  /** Cost of one answered turn from its trace: `estimatedCost`, and null when the trace has none. */
  cost?: (turn: { traceId: string | null; threadId: string }) => Promise<number | null>
  log?: (line: string) => void
  /** Scorers run beside `acerto` and `armadilha`; their scores are stored, never part of the verdict. */
  extraScorers?: MastraScorer<any, any, any, any>[]
}

const REPEATS_AFTER_PROVIDER_ERROR = 2
const INVALID_ABOVE = 0.05

type Dataset = Awaited<ReturnType<Mastra['datasets']['get']>>

/** `estimatedCost` of a turn's trace, summed over the models it used; null when no model priced it. */
export function mastraCost(mastra: Mastra): NonNullable<RoundArgs['cost']> {
  return async ({ traceId }) => {
    if (traceId === null) return null
    const store = await mastra.getStorage()?.getStore('observability')
    if (!store) return null
    const { groups } = await store.getMetricBreakdown({
      name: ['mastra_model_total_input_tokens', 'mastra_model_total_output_tokens'],
      groupBy: ['model'],
      aggregation: 'sum',
      filters: { traceIds: [traceId] },
    })
    const priced = groups.flatMap((group) =>
      typeof group.estimatedCost === 'number' ? [group.estimatedCost] : [],
    )
    return priced.length === 0 ? null : priced.reduce((sum, value) => sum + value, 0)
  }
}

function sum(values: readonly (number | null)[]): number | null {
  const present = values.filter((value): value is number => value !== null)
  return present.length === 0 ? null : present.reduce((total, value) => total + value, 0)
}

/** A shuffle fixed by the set's name, so a round that is run again asks in the same order. */
function shuffled<T>(values: readonly T[], seed: string): T[] {
  let state = [...seed].reduce((hash, char) => (Math.imul(hash, 31) + char.charCodeAt(0)) | 0, 7)
  const next = () => {
    state = (Math.imul(state, 1103515245) + 12345) | 0
    return (state >>> 0) / 2 ** 32
  }
  const out = [...values]
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j] as T, out[i] as T]
  }
  return out
}

async function mastraItemIds(dataset: Dataset): Promise<Map<string, string>> {
  const listed = await dataset.listItems({ page: 0, perPage: 100000 })
  const rows = Array.isArray(listed) ? listed : listed.items
  return new Map(rows.flatMap((row) => (row.externalId ? [[row.externalId, row.id] as const] : [])))
}

type Failure = FailureRow & { description: string | null }

/**
 * One round: every question to every arm, each question in a new conversation and for a new person, the answers
 * scored by code, the results stored in Mastra as experiments grouped by arm and repetition, and the report.
 *
 * The statistics are ours (`stats.ts`); the score is the scorers'; the cost is only what the trace says.
 */
export async function runRound(args: RoundArgs): Promise<RoundReport> {
  const log = args.log ?? ((line: string) => console.log(line))
  const { file, receipts, digest } = args.dataset
  const items = file.items
  if (!args.arms.some((arm) => arm.id === args.baseline)) {
    throw new RoundRefused('BASELINE_NOT_AN_ARM', args.baseline)
  }

  for (const lake of new Set(items.map((item) => item.metadata.lake))) {
    const held = receipts.some(
      (receipt) =>
        receipt.lake === lake &&
        receipt.datasetDigest === digest &&
        receipt.mismatches.length === 0,
    )
    if (!held) throw new RoundRefused('GOLD_NOT_CHECKED_ON_LAKE', lake)
  }

  const estimate = items.length * args.arms.length * args.attempts * args.perQuestionUsd
  log(`ESTIMATE usd=${estimate.toFixed(2)} ceiling=${args.ceilingUsd.toFixed(2)}`)
  if (estimate > args.ceilingUsd) {
    throw new RoundRefused(
      'BUDGET_ESTIMATE_OVER_CEILING',
      `${estimate.toFixed(2)} > ${args.ceilingUsd.toFixed(2)}`,
    )
  }

  for (const arm of args.arms) {
    const state = await arm.ready?.()
    if (state && !state.ready) throw new RoundRefused(state.code, arm.id)
  }

  const dataset = await args.mastra.datasets.get({ id: args.dataset.id })
  const itemIds = await mastraItemIds(dataset)
  const costOf = args.cost ?? mastraCost(args.mastra)
  const scorers = [acertoScorer, armadilhaScorer, ...(args.extraScorers ?? [])]

  const experiments = new Map<string, string>()
  for (const arm of args.arms) {
    for (let trial = 0; trial < args.attempts; trial += 1) {
      const created = await dataset.createExperiment({
        name: `${args.experimentSetId}.${arm.id}.t${trial}`,
        version: args.dataset.version,
        provenance: args.provenance,
        grouping: {
          experimentSetId: args.experimentSetId,
          comparisonId: args.experimentSetId,
          variantId: arm.id,
          trialIndex: trial,
        },
        metadata: {
          dataset: file.name,
          datasetVersion: file.version,
          digest,
          baseline: args.baseline,
        },
      })
      experiments.set(`${arm.id}|${trial}`, created.experimentId)
    }
  }

  const marks = new Map<ArmId, Map<string, ItemMarks>>(args.arms.map((arm) => [arm.id, new Map()]))
  const providerCodes = new Map<ArmId, Partial<Record<ProviderErrorCode, number>>>(
    args.arms.map((arm) => [arm.id, {}]),
  )
  const harnessErrors = new Map<ArmId, number>(args.arms.map((arm) => [arm.id, 0]))
  const costs = new Map<ArmId, (number | null)[]>(args.arms.map((arm) => [arm.id, []]))
  const failures: Failure[] = []
  const expectedScores = new Map<string, number>()
  const itemsByExternal = new Map(items.map((item) => [item.externalId, item]))
  let spent = 0
  let stopped = false

  const experimentIds = () => [...experiments.values()]
  const finish = async () => {
    for (const experimentId of experimentIds()) await dataset.finalizeExperiment({ experimentId })
  }

  for (const item of items) {
    if (stopped) break
    for (const arm of shuffled(args.arms, `${args.experimentSetId}.${item.externalId}`)) {
      for (let attempt = 0; attempt < args.attempts; attempt += 1) {
        if (spent >= args.ceilingUsd) {
          stopped = true
          break
        }
        const experimentId = experiments.get(`${arm.id}|${attempt}`) as string
        const mastraItemId = itemIds.get(item.externalId) as string
        const startedAt = new Date()
        const turn = await askWithRepeats(arm, item, attempt, args.experimentSetId, log)

        if (turn.kind === 'answered') {
          const turnCost = await costOf({ traceId: turn.traceId, threadId: turn.threadId })
          costs.get(arm.id)?.push(turnCost)
          spent += turnCost ?? 0
          const run = { input: item.input, output: turn.output, groundTruth: item.groundTruth }
          const scored = await Promise.all(
            scorers.map(async (scorer) => ({ scorer, result: await scorer.run(run) })),
          )
          const acerto = scored[0]?.result
          const unscored = acerto === undefined || typeof acerto.score !== 'number'
          if (unscored) {
            harnessErrors.set(arm.id, (harnessErrors.get(arm.id) ?? 0) + 1)
            log(`HARNESS_ERROR NO_ANSWER ${item.externalId}`)
          }
          const scores = scored.flatMap(({ scorer, result }) =>
            typeof result.score === 'number'
              ? [
                  {
                    scorerId: scorer.id,
                    score: result.score,
                    reason: typeof result.reason === 'string' ? result.reason : undefined,
                  },
                ]
              : [],
          )
          expectedScores.set(experimentId, (expectedScores.get(experimentId) ?? 0) + scores.length)
          const stored = await dataset.submitExperimentResult({
            experimentId,
            itemId: mastraItemId,
            attempt: 0,
            input: item.input,
            output: readAnswer(turn.output),
            groundTruth: item.groundTruth,
            startedAt,
            completedAt: new Date(),
            ...(turn.traceId ? { traceId: turn.traceId } : {}),
            scores,
            error: unscored ? { message: 'no answer to read', code: 'NO_ANSWER' } : null,
          })
          if (!unscored) {
            const correct = acerto.score === 1
            const held = marks.get(arm.id) as Map<string, ItemMarks>
            const own = held.get(item.externalId) ?? { cluster: item.metadata.template, marks: [] }
            own.marks.push(correct ? 1 : 0)
            held.set(item.externalId, own)
            if (!correct) {
              const trap = trapFallenInto(
                item.groundTruth.gold,
                item.groundTruth.traps,
                readAnswer(turn.output),
              )
              failures.push({
                externalId: item.externalId,
                arm: arm.id,
                attempt,
                traceId: turn.traceId,
                trapId: trap?.id ?? null,
                expectedPath: item.groundTruth.expectedPath,
                description: trap?.description ?? null,
              })
              await dataset
                .updateExperimentResult({
                  experimentId,
                  id: stored.id,
                  status: 'needs-review',
                  tags: [trap?.id ?? 'wrong_answer'],
                })
                .catch(() => log(`REVIEW_MARK_FAILED ${item.externalId}`))
            }
          }
        } else {
          const code = turn.code
          if (turn.kind === 'provider_error') {
            const held = providerCodes.get(arm.id) as Partial<Record<ProviderErrorCode, number>>
            held[turn.code] = (held[turn.code] ?? 0) + 1
          } else {
            harnessErrors.set(arm.id, (harnessErrors.get(arm.id) ?? 0) + 1)
            log(`HARNESS_ERROR ${code} ${item.externalId}`)
          }
          await dataset.submitExperimentResult({
            experimentId,
            itemId: mastraItemId,
            attempt: 0,
            input: item.input,
            groundTruth: item.groundTruth,
            startedAt,
            completedAt: new Date(),
            ...(turn.traceId ? { traceId: turn.traceId } : {}),
            error: { message: `${turn.kind}: ${code}`, code },
          })
        }
        log(`ROUND ${args.experimentSetId} arm=${arm.id} t${attempt} ${item.externalId}`)
      }
      if (stopped) break
    }
  }

  await finish()
  const warnings = await scoresMissing(args.mastra, expectedScores)
  for (const line of warnings) log(line)

  if (stopped) {
    log(`BUDGET_REACHED usd=${spent.toFixed(4)}`)
    throw new RoundRefused('BUDGET_REACHED', spent.toFixed(4), experimentIds(), spent)
  }

  const asked = items.length * args.attempts
  const armReports: ArmReport[] = args.arms.map((arm) => {
    const own = marks.get(arm.id) as ArmMarks
    const { answered, correct } = tally(own)
    const codes = providerCodes.get(arm.id) as Partial<Record<ProviderErrorCode, number>>
    const costUsd = sum(costs.get(arm.id) ?? [])
    return {
      arm: arm.id,
      answered,
      correct,
      wilson95: wilson95(correct, answered),
      providerErrors: Object.values(codes).reduce((total, count) => total + count, 0),
      providerErrorCodes: codes,
      harnessErrors: harnessErrors.get(arm.id) ?? 0,
      passK: args.attempts > 1 ? passK(own, args.attempts) : null,
      costUsd,
      costPerCorrectUsd: costUsd !== null && correct > 0 ? costUsd / correct : null,
    }
  })

  if (armReports.some((report) => report.providerErrors / asked > INVALID_ABOVE)) {
    return {
      kind: 'invalid',
      reason: 'ROUND_INVALID_PROVIDER_ERRORS',
      arms: armReports,
      experimentIds: experimentIds(),
    }
  }

  const pairsOver = (keep: (item: EvalItem) => boolean): PairReport[] => {
    const subset = (own: ArmMarks): ArmMarks =>
      new Map([...own].filter(([id]) => keep(itemsByExternal.get(id as ItemId) as EvalItem)))
    const base = subset(marks.get(args.baseline) as ArmMarks)
    return args.arms
      .filter((arm) => arm.id !== args.baseline)
      .map((arm) => ({
        arm: arm.id,
        baseline: args.baseline,
        ...pairedDifference(subset(marks.get(arm.id) as ArmMarks), base),
      }))
  }
  const grouped = (read: (item: EvalItem) => string) => {
    const out: Record<string, PairReport[]> = {}
    for (const key of new Set(items.map(read))) out[key] = pairsOver((item) => read(item) === key)
    return out
  }

  const trapCounts = new Map<string, { description: string; count: number }>()
  for (const failure of failures) {
    if (failure.trapId === null) continue
    const held = trapCounts.get(failure.trapId) ?? {
      description: failure.description ?? '',
      count: 0,
    }
    held.count += 1
    trapCounts.set(failure.trapId, held)
  }

  return {
    kind: 'valid',
    arms: armReports,
    pairs: pairsOver(() => true),
    byBand: grouped((item) => item.metadata.band),
    byDomain: grouped((item) => item.metadata.domain),
    bySource: grouped((item) => item.metadata.source),
    heldOut: pairsOver((item) => item.metadata.heldOut),
    byTrap: [...trapCounts].map(([trapId, held]) => ({ trapId, ...held })),
    failures: failures.map(({ description: _description, ...row }) => row),
    experimentIds: experimentIds(),
    warnings,
  }
}

/**
 * One question to one arm, in a conversation and for a person that no other question has. A provider error is
 * asked again (twice at most) with a new conversation; the last one is the turn's outcome.
 */
async function askWithRepeats(
  arm: Target,
  item: EvalItem,
  attempt: number,
  setId: string,
  log: (line: string) => void,
) {
  for (let repeat = 0; ; repeat += 1) {
    const name = `${setId}.${arm.id}.${item.externalId}.a${attempt}.r${repeat}`
    const turn = await arm.ask(item, {
      attempt,
      resourceId: `person.${name}`,
      threadId: `thread.${name}`,
    })
    if (turn.kind !== 'provider_error') return turn
    log(`PROVIDER_ERROR ${turn.code} ${item.externalId}`)
    if (repeat >= REPEATS_AFTER_PROVIDER_ERROR) return turn
  }
}

/** The score writes of Mastra are best-effort: check that every score the round sent is in the store. */
async function scoresMissing(mastra: Mastra, expected: Map<string, number>): Promise<string[]> {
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

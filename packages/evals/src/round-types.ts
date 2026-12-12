import type { MastraScorer } from '@mastra/core/evals'
import type { Mastra } from '@mastra/core/mastra'
import type { DatasetFile, ItemId } from './dataset.ts'
import type { GoldCheckReceipt } from './gold-check.ts'
import type { Interval, ItemMarks, PairStats } from './stats.ts'
import type { ArmId, ProviderErrorCode, Target, TurnResult } from './targets.ts'

export type RoundRefusal =
  | 'BUDGET_ESTIMATE_OVER_CEILING'
  | 'BUDGET_REACHED'
  | 'GOLD_NOT_CHECKED_ON_LAKE'
  | 'LAKE_NOT_READY'
  | 'BASELINE_NOT_AN_ARM'
  | 'BUDGET_NOT_A_NUMBER'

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

/** What the round needs of a scorer; method syntax so Mastra's typed scorers and its `checks` all fit. */
type RoundScorer = {
  id: string
  run(run: {
    input?: unknown
    output: unknown
    groundTruth?: unknown
  }): Promise<{ score?: unknown; reason?: unknown }>
}
type Scorers = RoundScorer[]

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
  extraScorers?: Scorers
  /** The most tool calls a question may make before `check-max-tool-calls` scores it 0. */
  maxToolCalls?: number
}

export type Dataset = Awaited<ReturnType<Mastra['datasets']['get']>>

export type Failure = FailureRow & { description: string | null }

/** Everything a round accumulates while it asks; the report is read from it at the end. */
export type Round = {
  args: RoundArgs
  log: (line: string) => void
  dataset: Dataset
  itemIds: Map<string, string>
  experiments: Map<string, string>
  scorers: Scorers
  costOf: NonNullable<RoundArgs['cost']>
  marks: Map<ArmId, Map<string, ItemMarks>>
  providerCodes: Map<ArmId, Partial<Record<ProviderErrorCode, number>>>
  harnessErrors: Map<ArmId, number>
  costs: Map<ArmId, (number | null)[]>
  failures: Failure[]
  expectedScores: Map<string, number>
  spent: number
}

export type Where = Parameters<Dataset['submitExperimentResult']>[0]
export type Answered = Extract<TurnResult, { kind: 'answered' }>

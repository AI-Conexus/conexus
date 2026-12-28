import type { MastraModelConfig } from '@mastra/core/llm'
import type { Mastra } from '@mastra/core/mastra'
import type { DatasetFile, ItemId } from './dataset.ts'
import type { GoldCheckReceipt } from './gold-check.ts'
import type { Judges } from './judge.ts'
import type { CalibrationSetFacts, JudgeCalibration } from './judge-calibration.ts'
import type { Interval, ItemMarks, PairStats } from './stats.ts'
import type { ProviderErrorCode, Target, TurnResult, VariantId } from './targets.ts'

export type ComparisonRefusal =
  | 'BUDGET_ESTIMATE_OVER_CEILING'
  | 'BUDGET_REACHED'
  | 'GOLD_NOT_CHECKED_ON_LAKE'
  | 'LAKE_NOT_READY'
  | 'BASELINE_NOT_AN_ARM'
  | 'BUDGET_NOT_A_NUMBER'
  | 'JUDGE_NOT_CALIBRATED'

/** A comparison that did not start, or stopped. What already ran is in Mastra and named by `experimentIds`. */
export class ComparisonRefused extends Error {
  readonly code: ComparisonRefusal
  readonly experimentIds: string[]
  readonly spentUsd: number
  constructor(code: ComparisonRefusal, detail = '', experimentIds: string[] = [], spentUsd = 0) {
    super(detail ? `${code} ${detail}` : code)
    this.code = code
    this.experimentIds = experimentIds
    this.spentUsd = spentUsd
  }
}

export type VariantReport = {
  arm: VariantId
  /** Questions the variant answered and that were scored: right, wrong and not attempted together. */
  answered: number
  correct: number
  /** The part of `answered` and `correct` that is analyses; the rest is numbers. */
  analyses: { answered: number; correct: number }
  /** Answered with nothing to compare (no figure, list or month in the text): not right, and not a wrong answer. */
  notAttempted: number
  wilson95: Interval
  providerErrors: number
  providerErrorCodes: Partial<Record<ProviderErrorCode, number>>
  harnessErrors: number
  passK: { k: number; allCorrect: number; of: number } | null
  costUsd: number | null
  costPerCorrectUsd: number | null
}
export type PairReport = PairStats & { arm: VariantId; baseline: VariantId }
export type FailureRow = {
  externalId: ItemId
  arm: VariantId
  attempt: number
  traceId: string | null
  trapId: string | null
  outcome: 'wrong' | 'not_attempted'
  expectedPath: string[]
}
export type ComparisonReport =
  | {
      kind: 'valid'
      arms: VariantReport[]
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
      arms: VariantReport[]
      experimentIds: string[]
    }

/** What the comparison needs of a scorer; method syntax so Mastra's typed scorers and its `checks` all fit. */
type ComparisonScorer = {
  id: string
  run(run: {
    input?: unknown
    output: unknown
    groundTruth?: unknown
  }): Promise<{ score?: unknown; reason?: unknown }>
}
type Scorers = ComparisonScorer[]

export type ComparisonArgs = {
  mastra: Mastra
  dataset: {
    id: string
    version: number
    digest: string
    file: DatasetFile
    receipts: GoldCheckReceipt[]
  }
  variants: Target[]
  baseline: VariantId
  /** Repetitions of each question; 1 unless the founder asks for more. */
  attempts: number
  ceilingUsd: number
  /** What one question is expected to cost, from a small comparison's traces or the price list. */
  perQuestionUsd: number
  /** What one judge call is expected to cost; a dataset with refusal or clarify items names it, and its calls count under the ceiling. */
  perJudgeUsd?: number
  experimentSetId: string
  /** The id each experiment takes, so a retried start converges on the same ones; Mastra draws one without it. */
  experimentIdOf?: (variant: VariantId, trial: number) => string
  /** Kept on each experiment beside the dataset's facts; the caller reads it back and owns any later write of it. */
  metadata?: Readonly<Record<string, unknown>>
  provenance: { source: 'ci' | 'local'; sourceId: string; sourceVersion: string }
  /** Cost of one answered turn from its trace: `estimatedCost`, and null when the trace has none. */
  cost?: (turn: { traceId: string | null; threadId: string }) => Promise<number | null>
  log?: (line: string) => void
  /** Scorers run beside `acerto` and `armadilha`; their scores are stored, never part of the verdict. */
  extraScorers?: Scorers
  /** The most tool calls a question may make before `check-max-tool-calls` scores it 0. */
  maxToolCalls?: number
  /** The model of the judge for refusals and questions back; Opus 5.5 unless a test stands in. */
  judgeModel?: MastraModelConfig
  /** What a calibration measured for that judge, and the marked set it measured; a dataset with refusal or clarify items needs both. */
  judgeCalibration?: JudgeCalibration | null
  calibrationSet?: CalibrationSetFacts
}

export type Dataset = Awaited<ReturnType<Mastra['datasets']['get']>>

export type Failure = FailureRow & { description: string | null }

/** Everything a comparison accumulates while it asks; the report is read from it at the end. */
export type Comparison = {
  args: ComparisonArgs
  log: (line: string) => void
  dataset: Dataset
  itemIds: Map<string, string>
  experiments: Map<string, string>
  scorers: Scorers
  judges: Judges
  costOf: NonNullable<ComparisonArgs['cost']>
  marks: Map<VariantId, Map<string, ItemMarks>>
  providerCodes: Map<VariantId, Partial<Record<ProviderErrorCode, number>>>
  harnessErrors: Map<VariantId, number>
  notAttempted: Map<VariantId, number>
  costs: Map<VariantId, (number | null)[]>
  failures: Failure[]
  expectedScores: Map<string, number>
  spent: number
}

export type Where = Parameters<Dataset['submitExperimentResult']>[0]
export type Answered = Extract<TurnResult, { kind: 'answered' }>

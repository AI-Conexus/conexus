import type { LabDatasetId, LabDraft, LabEstimate, ModelId } from '@conexus/contracts'
import { LAB_MAXIMUM_USD } from '@conexus/contracts'
import { calibrationHolds, estimateComparison, judgeAskOf, judgeFingerprint } from '@conexus/evals'
import type { MastraLanguageModel, ModelWithRetries } from '@mastra/core/agent'
import type { Mastra } from '@mastra/core/mastra'
import { estimateModelCost } from '@mastra/observability'
import type { LabConfig } from '../../../../infra/config/lab.ts'
import { Failure } from '../../../../infra/failure.ts'
import type { AccountModel } from '../../model-accounts/index.ts'
import { LAB_JUDGE, LAB_MODEL } from './agent.ts'
import type { LabAsked, LabVariant } from './experiments.ts'
import { measuredPrices, VARIANTS } from './experiments.ts'
import type { CompanyDataOf } from './lake-port.ts'
import { labLakePort } from './lake-port.ts'
import type { LabJudgeRecord, LabQuestions } from './questions.ts'
import { labQuestions } from './questions.ts'

/** A judge call at the judge model's list price. */
export function judgeCallUsd(usage: { inputTokens: number; outputTokens: number }): number {
  const cost = estimateModelCost({
    provider: 'anthropic',
    model: LAB_JUDGE.split('/').at(-1) ?? LAB_JUDGE,
    usage,
  })?.totalCost
  // The ceiling cannot count a model with no list price.
  if (cost === undefined) throw new Failure('INTERNAL_UNEXPECTED')
  return cost
}

/** A judge call's expected price: a short question and a short reply. */
export const PER_JUDGE_USD = judgeCallUsd({ inputTokens: 600, outputTokens: 150 })

export type PreflightDeps = {
  mastra: Mastra
  /** The models of the configured company's accounts (`labModels`); a test gives stand-ins. */
  models: (who: LabConfig, model: ModelId) => Promise<AccountModel[]>
  data: CompanyDataOf
  lab: LabConfig | undefined
  judgeRecord: () => Promise<LabJudgeRecord>
}

export type Asked = { datasetId: LabDatasetId; draft: LabDraft }

/** Everything a comparison runs on, checked before any model is called. */
export type Ready = {
  who: LabConfig
  set: LabQuestions
  names: LabAsked['models']
  models: Record<LabVariant, AccountModel[]>
  judge: LabJudgeRecord
  judgeModel: AccountModel['model']
  prices: Record<LabVariant, number | undefined>
  estimate: LabEstimate
}

async function lakeReady(deps: PreflightDeps, who: LabConfig): Promise<void> {
  const answer = await labLakePort(deps.data, who)
    .read({ kind: 'QUERY', sql: 'SELECT 1' })
    .catch((error: unknown) => {
      // The configured person is not a member of the configured company.
      if (error instanceof Failure && error.code === 'NOT_FOUND') {
        throw new Failure('LAB_NOT_CONFIGURED', { cause: error })
      }
      throw error
    })
  if (answer.kind !== 'ROWS') throw new Failure('LAB_DATA_NOT_READY')
}

async function calibratedJudge(deps: PreflightDeps, who: LabConfig, set: LabQuestions) {
  const [account] = await deps.models(who, LAB_JUDGE)
  const judgeModel = account?.model
  if (!judgeModel) throw new Failure('INTERNAL_UNEXPECTED')
  const judge = await deps.judgeRecord()
  const asks = [
    ...new Set(set.file.items.flatMap((item) => judgeAskOf(item.groundTruth.gold) ?? [])),
  ]
  if (!calibrationHolds(judge.record, judgeFingerprint(judgeModel), asks, judge.marks)) {
    throw new Failure('LAB_JUDGE_NOT_CALIBRATED')
  }
  return { judge, judgeModel }
}

/** The refusals of an estimate and of a start, and what they found. No model is called. */
export async function preflight(deps: PreflightDeps, asked: Asked): Promise<Ready> {
  const who = deps.lab
  if (!who) throw new Failure('LAB_NOT_CONFIGURED')
  const set = await labQuestions()
  if (asked.datasetId !== set.id) throw new Failure('NOT_FOUND')
  await lakeReady(deps, who)
  const names = { current: LAB_MODEL, draft: asked.draft.model ?? LAB_MODEL }
  const models = {
    current: await deps.models(who, names.current),
    draft: await deps.models(who, names.draft),
  }
  const { judge, judgeModel } = await calibratedJudge(deps, who, set)
  const measured = await measuredPrices(deps.mastra, set.id)
  const prices = { current: measured.get(names.current), draft: measured.get(names.draft) }
  const counted = estimateComparison({
    items: set.file.items,
    variants: VARIANTS.map((variant) => ({ perQuestionUsd: prices[variant] })),
    attempts: 1,
    perJudgeUsd: PER_JUDGE_USD,
  })
  const estimate = {
    ...{ questions: counted.questions, expectedUsd: counted.usd, measured: counted.measured },
    maximumUsd: LAB_MAXIMUM_USD,
  }
  return { who, set, names, models, judge, judgeModel, prices, estimate }
}

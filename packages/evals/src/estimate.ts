import type { EvalItem } from './dataset.ts'
import { judgeAskOf } from './scorers.ts'

/** What one question to one version is taken to cost while no comparison has measured its model (card #2578, decision 3). */
export const FIRST_PER_QUESTION_USD = 0.1

export type ComparisonEstimate = {
  questions: number
  /** The questions a judge scores, each a second paid call per turn. */
  judged: number
  usd: number
  /** False when some version had no measured price and `FIRST_PER_QUESTION_USD` stood in. */
  measured: boolean
}

/** What a comparison is expected to cost: every question to every version, plus a judge call for each judged one. */
export function estimateComparison(args: {
  items: readonly EvalItem[]
  variants: readonly { perQuestionUsd?: number | undefined }[]
  attempts: number
  perJudgeUsd?: number | undefined
}): ComparisonEstimate {
  const questions = args.items.length
  const judged = args.items.filter((item) => judgeAskOf(item.groundTruth.gold) !== null).length
  const judgeUsd = judged * (args.perJudgeUsd ?? 0)
  const usd = args.variants.reduce(
    (sum, variant) =>
      sum +
      args.attempts * (questions * (variant.perQuestionUsd ?? FIRST_PER_QUESTION_USD) + judgeUsd),
    0,
  )
  return {
    questions,
    judged,
    usd,
    measured: args.variants.every((variant) => variant.perQuestionUsd !== undefined),
  }
}

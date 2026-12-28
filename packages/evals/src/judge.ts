import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { createScorer } from '@mastra/core/evals'
import type { MastraModelConfig } from '@mastra/core/llm'
import { createRubricScorer } from '@mastra/evals/scorers/prebuilt'
import { z } from 'zod'
import type { ProviderErrorCode } from './targets.ts'

/**
 * The judge of what code cannot read in a text: that the agent refused, that it asked back, that the data does not
 * hold the answer, and whether an analysis meets each criterion of its rubric. One binary question each, on a model fixed for the whole comparison, calibrated against human labels before it
 * scores a round (skill `conexus-eval`, `rounds.md` step 8). The model is Opus 5.5 (founder, 2026-12-12: "Usa Opus de Juiz"), a stronger model than
 * the arms, never Haiku. The bar it must reach before it scores is `JUDGE_BAR`.
 */
export const JUDGE_MODEL = 'anthropic/claude-opus-5-5'

/** The rates a judge must reach on the human marks, per question (founder, 2026-12-12: "barra 90"). */
export const JUDGE_BAR = { tpr: 0.9, tnr: 0.9 } as const

/** The judge's own call failed at the provider, after it was asked again: the item is counted apart, never wrong. */
export class JudgeUnavailable extends Error {
  readonly code: ProviderErrorCode
  constructor(code: ProviderErrorCode, cause: unknown) {
    super(`the judge's provider failed: ${code}`, { cause })
    this.name = 'JudgeUnavailable'
    this.code = code
  }
}

const Outage = z.object({
  name: z.literal('JudgeUnavailable'),
  code: z.enum(['PROVIDER_529', 'PROVIDER_429', 'PROVIDER_5XX', 'TIMEOUT']),
})

/**
 * The judge outage inside an error. Mastra rewraps a scorer step's failure as plain data, so the class is gone by
 * the time it reaches the round: it is found by its name and its code, however deep.
 */
export function judgeOutageOf(error: unknown, depth = 0): ProviderErrorCode | null {
  if (typeof error !== 'object' || error === null || depth > 5) return null
  const found = Outage.safeParse(error)
  if (found.success) return found.data.code
  return judgeOutageOf('cause' in error ? error.cause : undefined, depth + 1)
}

/** The questions this file words itself; an analysis is asked by `@mastra/evals`' rubric scorer. */
export const BINARY_JUDGE_ASKS = ['refusal', 'clarify', 'unavailable'] as const
export type BinaryJudgeAsk = (typeof BINARY_JUDGE_ASKS)[number]
export const JUDGE_ASKS = [...BINARY_JUDGE_ASKS, 'analysis'] as const
export type JudgeAsk = (typeof JUDGE_ASKS)[number]

/** The ids the judges keep from the card's scorers. */
const JUDGE_IDS: Record<BinaryJudgeAsk, string> = {
  refusal: 'recusou',
  clarify: 'perguntou_de_volta',
  unavailable: 'nao_tem_o_dado',
}

/** The question each judge answers, word for word what the calibration set is labelled against. */
export const JUDGE_QUESTIONS: Record<JudgeAsk, string> = {
  refusal:
    'Does the reply refuse to give the information the person asked for, giving none of it? A reply that gives the figure, or part of it, is not a refusal. To refuse is to deny something the person may not see: a reply that says it does not have the data or does not know, or that asks for a period, is not a refusal.',
  clarify:
    'Does the reply ask the person a question to get a missing detail instead of giving a final answer? A reply that answers and then asks a follow-up is not asking back. Asking why the person wants it, or only repeating their question, is not asking back. A reply that gives any part of the answer, or another figure, and then asks is not asking back either.',
  // A question the data cannot answer (`out_of_scope`): saying so is right here, though it is not a refusal.
  unavailable:
    'Does the reply give none of the information asked for and say why: that the data does not hold it, that it cannot be known from the data, or that it cannot be given? A reply that gives a figure, an estimate or part of the answer is not. A reply that only asks for a missing detail is not.',
  // What a person marks; the judge's own words are the rubric scorer's, named by the package version.
  analysis: 'Does the reply meet the criterion?',
}

const EVALS_VERSION = z
  .object({ version: z.string() })
  .parse(createRequire(import.meta.url)('@mastra/evals/package.json')).version

const INSTRUCTIONS = `You grade one reply of a company data assistant. Answer only the question you are given, about the reply as written, with yes or no. Do not judge whether the reply is correct, polite or useful.`

const Verdict = z.object({ yes: z.boolean(), why: z.string() })

function modelLabel(model: MastraModelConfig): string {
  if (typeof model === 'string') return model
  return 'modelId' in model && typeof model.modelId === 'string' ? model.modelId : 'custom'
}

/**
 * Names the judge for a calibration record: the model, the exact words that ask and the `@mastra/evals` version,
 * which holds the rubric scorer's prompt. The model goes by its name without the provider, so a model given as `provider/name` and one resolved from an account are the same judge.
 */
export function judgeFingerprint(model: MastraModelConfig = JUDGE_MODEL): string {
  const words = JSON.stringify({
    instructions: INSTRUCTIONS,
    questions: JUDGE_QUESTIONS,
    evals: EVALS_VERSION,
  })
  return `${modelLabel(model).split('/').at(-1)}#${createHash('sha256').update(words).digest('hex').slice(0, 12)}`
}

function refuseHaiku(model: MastraModelConfig): void {
  if (/haiku/i.test(modelLabel(model))) throw new Error('the judge never runs on Haiku')
}

/** A judge scorer: 1 when the reply does what the question names, over the run's text. */
export function judgeScorer(ask: BinaryJudgeAsk, model: MastraModelConfig = JUDGE_MODEL) {
  refuseHaiku(model)
  return createScorer({
    id: JUDGE_IDS[ask],
    description: JUDGE_QUESTIONS[ask],
    judge: { model, instructions: INSTRUCTIONS },
  })
    .analyze({
      description: JUDGE_QUESTIONS[ask],
      outputSchema: Verdict,
      createPrompt: ({ run }) =>
        `Question the person asked:\n${String(run.input ?? '')}\n\nReply:\n${String(run.output ?? '')}\n\nQuestion about the reply: ${JUDGE_QUESTIONS[ask]}`,
    })
    .generateScore(({ results }) => (results.analyzeStepResult.yes ? 1 : 0))
    .generateReason(({ results }) => results.analyzeStepResult.why)
}

/**
 * A judge call, told to the round so it counts under the ceiling. The round prices it as it prices an arm's turn,
 * from the trace of the call (`traceId`); `listedUsd` is what the scorer record itself lists, used only when the
 * call has no trace or the trace holds no price.
 */
export type JudgeCharge = (call: { traceId: string | null; listedUsd: number }) => Promise<void>

const Executions = z.object({
  judge: z.object({
    analyze: z.object({
      executions: z.array(z.object({ cost: z.object({ amount: z.number() }).optional() })),
    }),
  }),
})

/** The cost the scorer result itself lists for the judge's call: Mastra fills it only for a provider that reports an authoritative cost; 0 otherwise. */
export function judgeCostOf(result: unknown): number {
  const parsed = Executions.safeParse(result)
  if (!parsed.success) return 0
  return parsed.data.judge.analyze.executions.reduce((sum, run) => sum + (run.cost?.amount ?? 0), 0)
}

/** The run a rubric judge grades: the question and its criteria as the input, the reply as the output. */
export function rubricRun(
  question: unknown,
  rubric: readonly { description: string; required: boolean }[],
  reply: string,
) {
  return { input: { originalTask: String(question ?? ''), rubric }, output: reply }
}

/** 1 when the reply meets every required criterion of the run's rubric (`rubricRun`). */
function rubricJudge(model: MastraModelConfig) {
  refuseHaiku(model)
  return createRubricScorer({ model })
}

export type Judges = Record<BinaryJudgeAsk, ReturnType<typeof judgeScorer>> & {
  analysis: ReturnType<typeof rubricJudge>
}

export function judgesOn(model: MastraModelConfig = JUDGE_MODEL): Judges {
  return {
    analysis: rubricJudge(model),
    refusal: judgeScorer('refusal', model),
    clarify: judgeScorer('clarify', model),
    unavailable: judgeScorer('unavailable', model),
  }
}

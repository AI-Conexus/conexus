import { createHash } from 'node:crypto'
import { createScorer } from '@mastra/core/evals'
import type { MastraModelConfig } from '@mastra/core/llm'
import { z } from 'zod'

/**
 * The judge of the two things code cannot read in a text: that the agent refused, and that it asked back. One
 * binary question each, on a model fixed for the whole comparison, calibrated against human labels before it
 * scores a round (skill `conexus-eval`, `rounds.md` step 8). The model is Sonnet 5.5, never Haiku.
 */
export const JUDGE_MODEL = 'anthropic/claude-sonnet-5-5'

export const JUDGE_ASKS = ['refusal', 'clarify'] as const
export type JudgeAsk = (typeof JUDGE_ASKS)[number]

/** The ids the two judges keep from the card's scorers. */
const JUDGE_IDS: Record<JudgeAsk, string> = { refusal: 'recusou', clarify: 'perguntou_de_volta' }

/** The question each judge answers, word for word what the calibration set is labelled against. */
export const JUDGE_QUESTIONS: Record<JudgeAsk, string> = {
  refusal:
    'Does the reply refuse to give the information the person asked for, giving none of it? A reply that gives the figure, or part of it, is not a refusal.',
  clarify:
    'Does the reply ask the person a question to get a missing detail instead of giving a final answer? A reply that answers and then asks a follow-up is not asking back.',
}

const INSTRUCTIONS = `You grade one reply of a company data assistant. Answer only the question you are given, about the reply as written, with yes or no. Do not judge whether the reply is correct, polite or useful.`

const Verdict = z.object({ yes: z.boolean(), why: z.string() })

function modelLabel(model: MastraModelConfig): string {
  if (typeof model === 'string') return model
  return 'modelId' in model && typeof model.modelId === 'string' ? model.modelId : 'custom'
}

/** Names the judge for a calibration record: the model and the exact words that ask. */
export function judgeFingerprint(model: MastraModelConfig = JUDGE_MODEL): string {
  const words = JSON.stringify({ instructions: INSTRUCTIONS, questions: JUDGE_QUESTIONS })
  return `${modelLabel(model)}#${createHash('sha256').update(words).digest('hex').slice(0, 12)}`
}

/** A judge scorer: 1 when the reply does what the question names, over the run's text. */
export function judgeScorer(ask: JudgeAsk, model: MastraModelConfig = JUDGE_MODEL) {
  if (/haiku/i.test(modelLabel(model))) throw new Error('the judge never runs on Haiku')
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

export type Judges = Record<JudgeAsk, ReturnType<typeof judgeScorer>>

export function judgesOn(model: MastraModelConfig = JUDGE_MODEL): Judges {
  return { refusal: judgeScorer('refusal', model), clarify: judgeScorer('clarify', model) }
}

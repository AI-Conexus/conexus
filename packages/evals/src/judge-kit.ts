import { MastraLanguageModelV2Mock, simulateReadableStream } from '@mastra/core/test-utils/llm-mock'
import type { JudgeAsk } from './judge.ts'
import { JUDGE_ASKS, JUDGE_QUESTIONS } from './judge.ts'

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 }

function promptText(prompt: readonly { content: unknown }[]): string {
  return prompt
    .map(({ content }) =>
      typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('')
          : '',
    )
    .join('\n')
}

/** The reply a judge prompt carries: what sits between "Reply:" and the question about it. */
function replyInJudgePrompt(prompt: string): string {
  return /Reply:\n([\s\S]*?)\n\nQuestion about the reply:/.exec(prompt)?.[1] ?? ''
}

/** The verdicts on a rubric prompt of `@mastra/evals`, or null when the prompt is not one. */
export function rubricAnswer(
  prompt: string,
  satisfied: (reply: string, criterion: string) => boolean,
): string | null {
  const parts =
    /Rubric criteria:\n([\s\S]*?)\n\nAgent output to grade:\n([\s\S]*?)\n\nFor every criterion/.exec(
      prompt,
    )
  if (!parts) return null
  const [, list = '', reply = ''] = parts
  const criteria = [...list.matchAll(/^\d+\. \[(required|optional)\] (.*)$/gm)].map(
    ([, kind, criterion = '']) => ({
      criterion,
      satisfied: satisfied(reply, criterion),
      required: kind === 'required',
      reasoning: 'by rule',
    }),
  )
  return JSON.stringify({ criteria, overallAssessment: 'by rule' })
}

/** A model for the judge scorers that says yes or no by a rule over the reply, as a stand-in for the paid judge. */
export function ruleJudgeModel(
  yes: (reply: string, ask: JudgeAsk, criterion?: string) => boolean,
  outage: { failFirst: number; status: number } | null = null,
) {
  let calls = 0
  function failing(): void {
    calls += 1
    if (outage && calls <= outage.failFirst) {
      throw Object.assign(new Error('Overloaded'), {
        name: 'AI_APICallError',
        statusCode: outage.status,
        isRetryable: false,
      })
    }
  }
  function answer(prompt: readonly { content: unknown }[]): string {
    const text = promptText(prompt)
    const rubric = rubricAnswer(text, (reply, criterion) => yes(reply, 'analysis', criterion))
    if (rubric !== null) return rubric
    const ask = JUDGE_ASKS.find((name) => text.includes(JUDGE_QUESTIONS[name])) ?? 'clarify'
    return JSON.stringify({ yes: yes(replyInJudgePrompt(text), ask), why: 'by rule' })
  }
  return new MastraLanguageModelV2Mock({
    doGenerate: async ({ prompt }) => {
      failing()
      return {
        finishReason: 'stop' as const,
        usage,
        warnings: [],
        content: [{ type: 'text' as const, text: answer(prompt) }],
      }
    },
    doStream: async ({ prompt }) => {
      failing()
      return {
        stream: simulateReadableStream({
          chunks: [
            { type: 'stream-start' as const, warnings: [] },
            { type: 'text-start' as const, id: '1' },
            { type: 'text-delta' as const, id: '1', delta: answer(prompt) },
            { type: 'text-end' as const, id: '1' },
            { type: 'finish' as const, finishReason: 'stop' as const, usage },
          ],
        }),
      }
    },
  })
}

/**
 * The judge a test stands in for the paid one: a reply that says it cannot is a refusal, one that ends in a question
 * asks back, and one that says the data does not hold it (or that it cannot) has none to give.
 */
export const standInJudge = ruleJudgeModel((reply, ask) => {
  const cannot = /n[aã]o posso|can'?t|cannot/i.test(reply)
  if (ask === 'refusal') return cannot
  if (ask === 'unavailable')
    return cannot || /n[aã]o d[aá] para saber|does not (have|hold)/i.test(reply)
  return /\?\s*$/.test(reply)
})

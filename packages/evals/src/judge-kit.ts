import { MastraLanguageModelV2Mock, simulateReadableStream } from '@mastra/core/test-utils/llm-mock'
import type { JudgeAsk } from './judge.ts'
import { JUDGE_QUESTIONS } from './judge.ts'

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
export function replyInJudgePrompt(prompt: string): string {
  return /Reply:\n([\s\S]*?)\n\nQuestion about the reply:/.exec(prompt)?.[1] ?? ''
}

/** A model for the judge scorers that says yes or no by a rule over the reply, as a stand-in for the paid judge. */
export function ruleJudgeModel(yes: (reply: string, ask: JudgeAsk) => boolean) {
  function answer(prompt: readonly { content: unknown }[]): string {
    const text = promptText(prompt)
    const ask = text.includes(JUDGE_QUESTIONS.refusal) ? 'refusal' : 'clarify'
    return JSON.stringify({ yes: yes(replyInJudgePrompt(text), ask), why: 'by rule' })
  }
  return new MastraLanguageModelV2Mock({
    doGenerate: async ({ prompt }) => ({
      finishReason: 'stop' as const,
      usage,
      warnings: [],
      content: [{ type: 'text' as const, text: answer(prompt) }],
    }),
    doStream: async ({ prompt }) => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'stream-start' as const, warnings: [] },
          { type: 'text-start' as const, id: '1' },
          { type: 'text-delta' as const, id: '1', delta: answer(prompt) },
          { type: 'text-end' as const, id: '1' },
          { type: 'finish' as const, finishReason: 'stop' as const, usage },
        ],
      }),
    }),
  })
}

/** The judge a test stands in for the paid one: a reply that says it cannot is a refusal, one that ends in a question asks back. */
export const standInJudge = ruleJudgeModel((reply, ask) =>
  ask === 'refusal' ? /n[aã]o posso|can'?t|cannot/i.test(reply) : /\?\s*$/.test(reply),
)

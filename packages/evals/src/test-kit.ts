import { createHash } from 'node:crypto'
import type { ReadAnswer } from '@conexus/hub-api'
import type { ToolsInput } from '@mastra/core/agent'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import { MastraLanguageModelV2Mock, simulateReadableStream } from '@mastra/core/test-utils/llm-mock'
import { MastraStorageExporter, Observability } from '@mastra/observability'
import type { DatasetFile } from './dataset.ts'
import { parseDatasetFile, syncDataset } from './dataset.ts'
import type { GoldCheckReceipt } from './gold-check.ts'
import type { LakePort } from './lake.ts'
import type { JudgeAsk } from './judge.ts'
import { JUDGE_QUESTIONS } from './judge.ts'
import { guardLake, lakeTools } from './lake-tools.ts'
import { must } from './must.ts'
import type { Target } from './targets.ts'
import { ArmId, labAgentTarget } from './targets.ts'

/** Pieces the tests of the régua share: a small dataset, a lake that answers by script, and an agent with a scripted model. */

export function item(
  n: number,
  gold: unknown,
  extra: { template?: string; lake?: string; trapValue?: number } = {},
) {
  return {
    externalId: `g1.purchasing.late_lines.${String(n).padStart(4, '0')}`,
    input: `question ${n}`,
    groundTruth: {
      gold,
      referenceSql: 'SELECT count(*) FROM po_line',
      expectedPath: ['filter cancelled lines before aggregating'],
      traps:
        extra.trapValue === undefined
          ? []
          : [
              {
                id: 'fan_out',
                description: 'joined orders and receipts',
                naiveValue: extra.trapValue,
              },
            ],
    },
    metadata: {
      source: 'g1',
      template: extra.template ?? `t${n}`,
      band: 'single_metric',
      domain: 'purchasing',
      projection: 'clean',
      vocabulary: 'plain',
      seed: 1,
      heldOut: false,
      lake: extra.lake ?? 'g1-clean',
    },
  }
}

export function dataset(items: unknown[]): DatasetFile {
  return parseDatasetFile({
    name: 'g1',
    version: 'v1',
    generator: { commit: 'abc', seed: 1 },
    items,
  })
}

export const DIGEST = createHash('sha256').update('dataset').digest('hex')

export function receipt(
  lake = 'g1-clean',
  overrides: Partial<GoldCheckReceipt> = {},
): GoldCheckReceipt {
  return {
    datasetDigest: DIGEST,
    lake,
    checkedAt: '2026-12-11T00:00:00.000Z',
    items: 1,
    mismatches: [],
    ...overrides,
  }
}

export async function freshMastra(file: DatasetFile, options: { observed?: boolean } = {}) {
  const mastra = new Mastra({
    storage: new InMemoryStore(),
    logger: false,
    ...(options.observed
      ? {
          observability: new Observability({
            configs: {
              default: { serviceName: 'evals-test', exporters: [new MastraStorageExporter()] },
            },
          }),
        }
      : {}),
  })
  const synced = await syncDataset(mastra, file)
  return {
    mastra,
    dataset: {
      id: synced.datasetId,
      version: synced.version,
      digest: DIGEST,
      file,
      receipts: [receipt()],
    },
  }
}

/** What the scripted model does on one call: say a text, call a tool, or fail like the provider. */
export type ModelTurn =
  | { text: string }
  | { tool: string; input: Record<string, unknown>; after?: string; thenFail?: number }
  | { fail: number }

function providerError(statusCode: number) {
  return Object.assign(new Error('Overloaded'), {
    name: 'AI_APICallError',
    statusCode,
    isRetryable: false,
  })
}

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 }

/** An agent whose model reads the question and the call count and does what the script says. */
export function scriptedAgent(
  script: (question: string, call: number) => ModelTurn,
  options: { tools?: ToolsInput; priced?: { provider: string; modelId: string } } = {},
) {
  const calls = new Map<string, number>()
  const model = new MastraLanguageModelV2Mock({
    ...(options.priced ?? {}),
    doGenerate: async ({ prompt }) => {
      const last = prompt[prompt.length - 1]
      const question = String(
        [...prompt]
          .reverse()
          .flatMap((message) => (message.role === 'user' ? message.content : []))
          .map((part) => (part.type === 'text' ? part.text : ''))
          .find(Boolean) ?? '',
      )
      if (last?.role === 'tool') {
        const turn = script(question, calls.get(question) ?? 0)
        if ('thenFail' in turn && turn.thenFail) throw providerError(turn.thenFail)
        return {
          finishReason: 'stop' as const,
          usage,
          warnings: [],
          content: [
            { type: 'text' as const, text: 'after' in turn && turn.after ? turn.after : 'done' },
          ],
        }
      }
      const n = (calls.get(question) ?? 0) + 1
      calls.set(question, n)
      const turn = script(question, n)
      if ('fail' in turn) {
        throw providerError(turn.fail)
      }
      if ('tool' in turn) {
        return {
          finishReason: 'tool-calls' as const,
          usage,
          warnings: [],
          content: [
            {
              type: 'tool-call' as const,
              toolCallId: `t${n}`,
              toolName: turn.tool,
              input: JSON.stringify(turn.input),
            },
          ],
        }
      }
      return {
        finishReason: 'stop' as const,
        usage,
        warnings: [],
        content: [{ type: 'text' as const, text: turn.text }],
      }
    },
  })
  return {
    calls,
    agent: new Agent({
      id: 'lab',
      name: 'lab',
      instructions: 'Answer from the lake.',
      model,
      maxRetries: 0,
      ...(options.tools ? { tools: options.tools } : {}),
    }),
  }
}

export function rows(...cells: string[][]): ReadAnswer {
  return { kind: 'ROWS', columns: [], rows: cells, more: false, copiedAt: null }
}

export function scriptedLake(
  answers: ReadAnswer | ReadAnswer[] | ((sql: string) => ReadAnswer),
): LakePort & { reads: string[] } {
  const reads: string[] = []
  let next = 0
  return {
    reads,
    async describe() {
      return { kind: 'CATALOG_UNAVAILABLE' }
    },
    async read(request) {
      reads.push(request.sql)
      if (typeof answers === 'function') return answers(request.sql)
      if (!Array.isArray(answers)) return answers
      return must(answers[Math.min(next++, answers.length - 1)], 'scripted answer')
    },
  }
}

export function armOf(
  id: string,
  script: Parameters<typeof scriptedAgent>[0],
  lake: LakePort = scriptedLake(rows(['1'])),
  priced?: { provider: string; modelId: string },
) {
  const waits: number[] = []
  const guarded = guardLake(lake, { wait: async (ms) => void waits.push(ms) })
  const { agent, calls } = scriptedAgent(script, {
    tools: lakeTools(guarded),
    ...(priced ? { priced } : {}),
  })
  return {
    target: labAgentTarget(ArmId.parse(id), agent, guarded),
    agent,
    calls,
    lake: guarded,
    waits,
  }
}

/** A target that notes the conversation and the person of every question it is asked. */
export function spied(target: Target) {
  const seen: { threadId: string; resourceId: string; question: string }[] = []
  return {
    seen,
    target: {
      ...target,
      ask: (entry, context) => {
        seen.push({
          threadId: context.threadId,
          resourceId: context.resourceId,
          question: entry.input,
        })
        return target.ask(entry, context)
      },
    } satisfies Target,
  }
}

/** Shared by the tests of the round driver. */

export function armId(id: string): ArmId {
  return ArmId.parse(id)
}

/** The number a question of `item` carries: "question 3" is 3. */
export function questionNumber(question: string): number {
  return Number(question.replace('question ', ''))
}

export function says(value: number): ModelTurn {
  return { text: `Resposta: ${value}` }
}

/** Six counting questions, gold n for question n; trap: the naive value of every question is n + 100. */
export function six(): DatasetFile {
  return dataset(
    [1, 2, 3, 4, 5, 6].map((n) => item(n, { kind: 'count', value: n }, { trapValue: n + 100 })),
  )
}

const provenance = { source: 'local', sourceId: 'g1-v1-seed1', sourceVersion: 'abc' } as const

function quiet(): undefined {
  return undefined
}

/** The arguments of a round that every test of the driver shares; the test adds the Mastra, the dataset and the arms. */
export function base(overrides: Record<string, unknown> = {}) {
  return {
    attempts: 1,
    ceilingUsd: 30,
    perQuestionUsd: 0.01,
    experimentSetId: 'set1',
    provenance,
    log: quiet,
    cost: async () => 0.01,
    ...overrides,
  }
}

/** A script whose model reads the lake once and then says the answer. */
export function readsThenSays(q: string, call: number): ModelTurn {
  return call === 1
    ? { tool: 'data_read', input: { sql: 'SELECT 1' }, after: `Resposta: ${questionNumber(q)}` }
    : says(questionNumber(q))
}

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
  const answer = (prompt: readonly { content: unknown }[]) => {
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

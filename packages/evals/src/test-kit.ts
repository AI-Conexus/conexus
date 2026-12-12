import { createHash } from 'node:crypto'
import type { ReadAnswer } from '@conexus/hub-api'
import type { ToolsInput } from '@mastra/core/agent'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import { MastraLanguageModelV2Mock } from '@mastra/core/test-utils/llm-mock'
import { MastraStorageExporter, Observability } from '@mastra/observability'
import { responderTool } from './answer.ts'
import type { DatasetFile } from './dataset.ts'
import { parseDatasetFile, syncDataset } from './dataset.ts'
import type { GoldCheckReceipt } from './gold-check.ts'
import type { LakePort } from './lake.ts'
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

/** What the scripted model does on one call: say a text, call `responder`, or fail like the provider. */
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
      tools: { responder: responderTool, ...(options.tools ?? {}) },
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

/** An assistant message that holds one result for each tool call made, as Mastra stores a run's output (testing T24). */
export function toolCalls(...made: { args: Record<string, unknown>; tool?: string }[]) {
  return [
    {
      id: '1',
      role: 'assistant',
      content: {
        format: 2,
        parts: made.map(({ args, tool = 'responder' }, index) => ({
          type: 'tool-invocation',
          toolInvocation: {
            state: 'result',
            toolCallId: String.fromCharCode(97 + index),
            toolName: tool,
            args,
            result: {},
          },
        })),
      },
    },
  ]
}

export function call(args: Record<string, unknown>, tool = 'responder') {
  return toolCalls({ args, tool })
}

/** The output of an agent that only said a line. */
export function text(line: string) {
  return [
    {
      id: '1',
      role: 'assistant',
      content: { format: 2, parts: [{ type: 'text', text: line }], content: line },
    },
  ]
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

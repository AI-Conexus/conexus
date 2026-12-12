import { createHash } from 'node:crypto'
import type { ReadAnswer } from '@conexus/hub-api'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import { MastraLanguageModelV2Mock } from '@mastra/core/test-utils/llm-mock'
import { responderTool } from './answer.ts'
import type { DatasetFile } from './dataset.ts'
import { parseDatasetFile, syncDataset } from './dataset.ts'
import type { GoldCheckReceipt } from './gold-check.ts'
import type { LakePort } from './lake.ts'
import { guardLake, lakeTools } from './lake-tools.ts'
import type { ArmId, Target } from './targets.ts'
import { labAgentTarget } from './targets.ts'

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

export async function freshMastra(file: DatasetFile) {
  const mastra = new Mastra({ storage: new InMemoryStore() })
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
  | { tool: string; input: Record<string, unknown>; then?: string }
  | { fail: number }

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 }

/** An agent whose model reads the question and the call count and does what the script says. */
export function scriptedAgent(
  script: (question: string, call: number) => ModelTurn,
  options: { tools?: Record<string, unknown> } = {},
) {
  const calls = new Map<string, number>()
  const model = new MastraLanguageModelV2Mock({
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
        return {
          finishReason: 'stop' as const,
          usage,
          warnings: [],
          content: [
            { type: 'text' as const, text: 'then' in turn && turn.then ? turn.then : 'done' },
          ],
        } as never
      }
      const n = (calls.get(question) ?? 0) + 1
      calls.set(question, n)
      const turn = script(question, n)
      if ('fail' in turn) {
        throw Object.assign(new Error('Overloaded'), {
          name: 'AI_APICallError',
          statusCode: turn.fail,
          isRetryable: false,
        })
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
        } as never
      }
      return {
        finishReason: 'stop' as const,
        usage,
        warnings: [],
        content: [{ type: 'text' as const, text: turn.text }],
      } as never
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
      tools: { responder: responderTool, ...(options.tools ?? {}) } as never,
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
      return answers[Math.min(next++, answers.length - 1)] as ReadAnswer
    },
  }
}

export function armOf(
  id: string,
  script: Parameters<typeof scriptedAgent>[0],
  lake: LakePort = scriptedLake(rows(['1'])),
) {
  const waits: number[] = []
  const guarded = guardLake(lake, { wait: async (ms) => void waits.push(ms) })
  const { agent, calls } = scriptedAgent(script, { tools: lakeTools(guarded) })
  return { target: labAgentTarget(id as ArmId, agent, guarded), calls, lake: guarded, waits }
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

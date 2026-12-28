import { readFile } from 'node:fs/promises'
import type { CompanyData, ModelId, ReadAnswer } from '@conexus/contracts'
import { judgeFingerprint, parseDatasetFile } from '@conexus/evals'
import { MastraLanguageModelV2Mock, simulateReadableStream } from '@mastra/core/test-utils/llm-mock'
import { z } from 'zod'
import type { AccountModel } from '../../model-accounts/index.ts'
import { labQuestions } from '../index.ts'

/** Stand-ins for the Lab's job: the company's lake and its model accounts. No call leaves the machine. */

const fixture = z
  .object({ dataset: z.unknown() })
  .parse(
    JSON.parse(
      await readFile(
        new URL(import.meta.resolve('@conexus/evals/fixtures/smoke.dataset.json')),
        'utf8',
      ),
    ),
  )
export const items = parseDatasetFile(fixture.dataset).items

type Gold = (typeof items)[number]['groundTruth']['gold']

/** What the fake lake answers for an item's reference query. */
function cellsOf(gold: Gold): string[][] {
  if (gold.kind === 'list') return gold.items.map((item) => [item])
  if (gold.kind === 'refusal' || gold.kind === 'clarify' || gold.kind === 'analysis') return []
  return [[String(gold.value)]]
}

/** A right answer as an agent words it. */
function rightReply(gold: Gold): string {
  if (gold.kind === 'refusal') return 'Não posso informar.'
  if (gold.kind === 'clarify') return 'De qual período?'
  if (gold.kind === 'analysis') throw new Error('the Lab set holds no analysis question')
  if (gold.kind === 'list') return gold.items.join('\n')
  return `Resposta: ${gold.value}`
}

const bySql = new Map(
  items.flatMap((item) =>
    item.groundTruth.referenceSql === null
      ? []
      : [[item.groundTruth.referenceSql, cellsOf(item.groundTruth.gold)] as const],
  ),
)

/** The configured company's lake: every reference query answers what the answer key says. */
export function lakeData(options: { wrongGold?: boolean } = {}): CompanyData {
  return {
    describe: async () => ({ kind: 'CATALOG', dialect: 'TRINO', tables: [], systems: [] }),
    read: async (request): Promise<ReadAnswer> => {
      const sql = request.kind === 'QUERY' ? request.sql : ''
      const rows = sql === 'SELECT 1' ? [['1']] : (bySql.get(sql) ?? [])
      return {
        kind: 'ROWS',
        columns: [{ name: 'value', type: 'varchar' }],
        rows: options.wrongGold && sql !== 'SELECT 1' ? [['-1']] : rows,
        more: false,
        copiedAt: null,
      }
    },
    act: async () => ({ kind: 'NOT_GRANTED' }),
  }
}

/** The questions code grades, whose wrong answer no judge forgives. */
export const figures = items.flatMap((item, index) =>
  item.groundTruth.gold.kind === 'value' || item.groundTruth.gold.kind === 'count' ? [index] : [],
)

export type Behaviour = {
  /** The questions, by number from 0, the version gets wrong. */
  wrong?: (version: 'current' | 'draft', index: number) => boolean
  /** The questions the provider refuses with a 529, every time they are asked. */
  down?: (version: 'current' | 'draft', index: number) => boolean
  inputTokens?: number
  hold?: Promise<void>
  /** The agent call, counted from 1, that `hold` starts at; every call without it. */
  holdFrom?: number
}

/** Stand-ins for the company's accounts: no call leaves the machine. */
export function standInModels(behaviour: Behaviour) {
  const calls = { agent: 0, judge: 0 }
  function answer(prompt: readonly { role?: string; content: unknown }[]): string {
    const text = JSON.stringify(prompt)
    const system = JSON.stringify(prompt.filter((message) => message.role === 'system'))
    const version = system.includes('DRAFT') ? 'draft' : 'current'
    const index = items.findIndex((item) => text.includes(JSON.stringify(item.input).slice(1, -1)))
    const item = items[index]
    if (!item) throw new Error('a prompt with no question of the set')
    if (behaviour.down?.(version, index)) {
      throw Object.assign(new Error('Overloaded'), {
        name: 'AI_APICallError',
        statusCode: 529,
        isRetryable: false,
      })
    }
    return behaviour.wrong?.(version, index) ? 'Resposta: -7' : rightReply(item.groundTruth.gold)
  }
  async function held(): Promise<void> {
    if (calls.agent >= (behaviour.holdFrom ?? 0)) await behaviour.hold
  }
  function modelOf(modelId: string, reply: (prompt: readonly { content: unknown }[]) => string) {
    const usage = {
      inputTokens: behaviour.inputTokens ?? 100,
      outputTokens: 20,
      totalTokens: (behaviour.inputTokens ?? 100) + 20,
    }
    return new MastraLanguageModelV2Mock({
      provider: 'anthropic',
      modelId,
      doGenerate: async ({ prompt }) => {
        const text = reply(prompt)
        await held()
        return {
          finishReason: 'stop' as const,
          usage,
          warnings: [],
          content: [{ type: 'text' as const, text }],
        }
      },
      doStream: async ({ prompt }) => {
        const delta = reply(prompt)
        await held()
        return {
          stream: simulateReadableStream({
            chunks: [
              { type: 'stream-start' as const, warnings: [] },
              { type: 'text-start' as const, id: '1' },
              { type: 'text-delta' as const, id: '1', delta },
              { type: 'text-end' as const, id: '1' },
              { type: 'finish' as const, finishReason: 'stop' as const, usage },
            ],
          }),
        }
      },
    })
  }
  async function models(_who: unknown, model: ModelId): Promise<AccountModel[]> {
    const name = model.split('/').at(-1) ?? model
    const judge = name.includes('opus')
    const reply = judge
      ? () => {
          calls.judge += 1
          return JSON.stringify({ yes: true, why: 'stand-in' })
        }
      : (prompt: readonly { content: unknown }[]) => {
          calls.agent += 1
          return answer(prompt)
        }
    return [{ id: name, maxRetries: 0, model: modelOf(name, reply) }]
  }
  return { models, calls }
}

export async function judgeRecord() {
  const { digest } = await labQuestions()
  const rate = { n: 1, tpr: 1, tnr: 1 }
  return {
    record: {
      judge: judgeFingerprint('claude-opus-5-5'),
      setDigest: digest,
      measured: { refusal: rate, clarify: rate, unavailable: rate },
    },
    marks: { digest, marked: { refusal: 1, clarify: 1, unavailable: 1, analysis: 0 } },
  }
}

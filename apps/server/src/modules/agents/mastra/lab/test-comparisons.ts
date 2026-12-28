import { readFile } from 'node:fs/promises'
import type { TestContext } from 'node:test'
import type { CompanyData, ModelId, ReadAnswer } from '@conexus/contracts'
import { CompanyId, LabDraft, PersonId } from '@conexus/contracts'
import { judgeFingerprint, parseDatasetFile } from '@conexus/evals'
import { rubricAnswer } from '@conexus/evals/judge-kit'
import { MastraLanguageModelV2Mock, simulateReadableStream } from '@mastra/core/test-utils/llm-mock'
import { createTestDatabase, silent } from '../../../../testing/test-database.ts'
import type { AccountModel } from '../../model-accounts/index.ts'
import {
  createComparisons,
  createDecide,
  createLabMastra,
  labQuestions,
  readComparison,
  seedQuestions,
} from '../index.ts'

/** Stand-ins for the Lab's job: the company's lake and its model accounts. No call leaves the machine. */

export const items = parseDatasetFile(
  JSON.parse(
    await readFile(
      new URL(import.meta.resolve('@conexus/evals/fixtures/lab-pt.dataset.json')),
      'utf8',
    ),
  ),
).items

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
  if (gold.kind === 'list') return gold.items.join('\n')
  if (gold.kind === 'analysis') {
    const written = gold.numbers.map(({ anyOf }) =>
      anyOf[0]?.value.toLocaleString('pt-BR', { maximumFractionDigits: 2 }),
    )
    return `Os números: ${written.join('; ')}.`
  }
  return `Resposta: ${gold.value}`
}

const bySql = new Map<string, string[][]>()
for (const { groundTruth } of items) {
  const { gold, referenceSql } = groundTruth
  if (referenceSql !== null) bySql.set(referenceSql, cellsOf(gold))
  if (gold.kind !== 'analysis') continue
  for (const number of gold.numbers) {
    bySql.set(number.referenceSql, [number.anyOf.map((form) => String(form.value))])
  }
}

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

function textOf(prompt: readonly { content: unknown }[]): string {
  const parts = prompt.flatMap(({ content }) => (Array.isArray(content) ? content : [content]))
  return parts.map((part) => (typeof part === 'string' ? part : Object(part).text)).join('\n')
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
      ? (prompt: readonly { content: unknown }[]) => {
          calls.judge += 1
          const rubric = rubricAnswer(textOf(prompt), () => true)
          return rubric ?? JSON.stringify({ yes: true, why: 'stand-in' })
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
      measured: { refusal: rate, clarify: rate, unavailable: rate, analysis: rate },
    },
    marks: { digest, marked: { refusal: 1, clarify: 1, unavailable: 1, analysis: 1 } },
  }
}

export const KEY = '0b6c1a52-7c1f-4a7e-9a55-000000000001'

export async function labOn(t: TestContext, behaviour: Behaviour = {}, extra: object = {}) {
  const database = await createTestDatabase(t)
  const mastra = createLabMastra(database.mastraPool, silent)
  await seedQuestions(mastra)
  const standIn = standInModels(behaviour)
  const deps = {
    mastra,
    models: standIn.models,
    data: () => lakeData(),
    lab: { companyId: CompanyId.parse('c'.repeat(32)), personId: PersonId.parse('p'.repeat(32)) },
    version: '1.0.0',
    judgeRecord,
    log: silent,
    ...extra,
  }
  const comparisons = createComparisons(deps)
  const decide = createDecide(mastra, comparisons, silent)
  const asked = {
    datasetId: (await labQuestions()).id,
    draft: LabDraft.parse({ instructions: 'DRAFT: answer the question.' }),
  }
  return { mastra, deps, comparisons, decide, asked, calls: standIn.calls }
}

export async function ended(
  on: { mastra: Parameters<typeof readComparison>[0] },
  comparisons: ReturnType<typeof createComparisons>,
  id: Parameters<typeof readComparison>[2],
) {
  for (let tries = 0; tries < 600; tries += 1) {
    const state = await readComparison(on.mastra, comparisons, id)
    if (state.state !== 'running') return state
    // biome-ignore lint/plugin: the job has no event to await, and a shorter poll drains the database pool
    await new Promise((done) => setTimeout(done, 1_000))
  }
  throw new Error('the comparison did not end')
}

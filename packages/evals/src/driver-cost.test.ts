import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'
import { RoundRefused, runRound } from './driver.ts'
import { estimateRound, FIRST_PER_QUESTION_USD } from './estimate.ts'
import { must } from './must.ts'
import type { AskContext, Target } from './targets.ts'
import {
  armId,
  armOf,
  base,
  dataset,
  freshMastra,
  item,
  questionNumber,
  readsThenSays,
  rows,
  says,
  scriptedLake,
  six,
} from './test-kit.ts'

// Mastra prints a failing model call with `console.error`; the 529 test makes the model fail on purpose.
const failed = mock.method(console, 'error', () => undefined)
after(() => {
  failed.mock.restore()
})

test('a turn that failed on the lake is priced too, and counts toward the ceiling', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const dead = armOf(
    'base',
    readsThenSays,
    scriptedLake((sql) => (sql === 'SELECT 1' ? { kind: 'DEADLINE' } : rows(['1']))),
  )
  const calls: string[] = []
  await assert.rejects(
    runRound({
      ...base({
        ceilingUsd: 0.25,
        perQuestionUsd: 0.01,
        cost: async ({ traceId }: { traceId: string | null }) => {
          calls.push(traceId ?? 'none')
          return 0.1
        },
      }),
      mastra,
      dataset: ds,
      arms: [dead.target],
      baseline: armId('base'),
    }),
    (error: unknown) => error instanceof RoundRefused && error.code === 'BUDGET_REACHED',
  )
  assert.equal(calls.length, 3)
})

test('a turn with a tool step and then a 529 has no trace, is priced by its conversation, and counts toward the ceiling', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const store = must(await mastra.getStorage()?.getStore('observability'), 'observability store')
  const dying = armOf('base', () => ({
    tool: 'data_read',
    input: { sql: 'SELECT 1' },
    thenFail: 529,
  }))
  const priced = {
    ...dying.target,
    ask: async (entry: Parameters<typeof dying.target.ask>[0], context: AskContext) => {
      await store.batchCreateMetrics({
        metrics: [
          {
            metricId: context.threadId,
            timestamp: new Date(),
            name: 'mastra_model_total_input_tokens',
            value: 10,
            threadId: context.threadId,
            model: 'm',
            estimatedCost: 0.1,
            costUnit: 'usd',
            labels: {},
          },
        ],
      })
      return dying.target.ask(entry, context)
    },
  } satisfies Target
  await assert.rejects(
    runRound({
      ...base({ ceilingUsd: 0.25, perQuestionUsd: 0.01, cost: undefined }),
      mastra,
      dataset: ds,
      arms: [priced],
      baseline: armId('base'),
    }),
    (error: unknown) =>
      error instanceof RoundRefused && error.code === 'BUDGET_REACHED' && error.spentUsd > 0.25,
  )
})

test('with the default exporter the measured cost reaches the ceiling and stops the round', async () => {
  const { mastra, dataset: ds } = await freshMastra(six(), { observed: true })
  const priced = armOf('base', (q) => says(questionNumber(q)), scriptedLake(rows(['1'])), {
    provider: 'anthropic',
    modelId: 'claude-sonnet-5-5',
  })
  // An agent that no Mastra holds records no trace.
  mastra.addAgent(priced.agent)
  await assert.rejects(
    runRound({
      ...base({ ceilingUsd: 0.0002, perQuestionUsd: 0.00001, cost: undefined }),
      mastra,
      dataset: ds,
      arms: [priced.target],
      baseline: armId('base'),
    }),
    (error: unknown) =>
      error instanceof RoundRefused && error.code === 'BUDGET_REACHED' && error.spentUsd >= 0.0002,
  )
  assert.ok(priced.calls.size < 6, 'the round stopped before asking every question')
})

test('the estimate is every question to both versions plus the judge calls, and says when no price was measured', () => {
  const { items } = dataset([
    item(1, { kind: 'count', value: 1 }),
    item(2, { kind: 'count', value: 2 }),
    item(3, { kind: 'refusal', reason: 'sensitive' }),
  ])
  const guessed = estimateRound({ items, arms: [{}, {}], attempts: 1, perJudgeUsd: 0.02 })
  assert.equal(guessed.questions, 3)
  assert.equal(guessed.judged, 1)
  assert.equal(guessed.measured, false)
  assert.equal(guessed.usd.toFixed(4), (2 * (3 * FIRST_PER_QUESTION_USD + 0.02)).toFixed(4))
  const half = estimateRound({ items, arms: [{ perQuestionUsd: 0.05 }, {}], attempts: 1 })
  assert.equal(half.measured, false)
  const measured = estimateRound({
    items,
    arms: [{ perQuestionUsd: 0.05 }, { perQuestionUsd: 0.07 }],
    attempts: 1,
  })
  assert.equal(measured.measured, true)
  assert.equal(measured.usd.toFixed(4), (3 * 0.05 + 3 * 0.07).toFixed(4))
})

test('a turn with no price counts the expected price of its arm against the ceiling', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const arm = armOf('base', (q) => says(questionNumber(q)))
  await assert.rejects(
    runRound({
      ...base({ ceilingUsd: 0.25, perQuestionUsd: 0.01, cost: async () => null }),
      mastra,
      dataset: ds,
      arms: [{ ...arm.target, perQuestionUsd: 0.1 }],
      baseline: armId('base'),
    }),
    // Estimate 6 x 0.10 = 0.60 is over the ceiling, so nothing is asked.
    (error: unknown) =>
      error instanceof RoundRefused && error.code === 'BUDGET_ESTIMATE_OVER_CEILING',
  )
  // One question is asked twice, so seven turns cost more than the six the estimate counted.
  const flaky = armOf('base', (q, call) =>
    questionNumber(q) === 1 && call === 1 ? { fail: 529 } : says(questionNumber(q)),
  )
  await assert.rejects(
    runRound({
      ...base({ ceilingUsd: 0.06, perQuestionUsd: 0.01, cost: async () => null }),
      mastra,
      dataset: ds,
      experimentSetId: 'set2',
      arms: [flaky.target],
      baseline: armId('base'),
    }),
    (error: unknown) => error instanceof RoundRefused && error.code === 'BUDGET_REACHED',
  )
})

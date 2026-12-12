import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'
import { ItemIdSchema } from './dataset.ts'
import { RoundRefused, runRound } from './driver.ts'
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
  receipt,
  rows,
  says,
  scriptedLake,
  six,
  spied,
} from './test-kit.ts'

// Mastra prints a failing model call with `console.error`; the 529 test makes the model fail on purpose.
const failed = mock.method(console, 'error', () => undefined)
after(() => {
  failed.mock.restore()
})

test('a round whose estimate passes the ceiling does not start', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const probe = spied(armOf('base', (q) => says(questionNumber(q))).target)
  await assert.rejects(
    runRound({
      ...base({ ceilingUsd: 0.05, perQuestionUsd: 0.01 }),
      mastra,
      dataset: ds,
      arms: [probe.target],
      baseline: armId('base'),
    }),
    (error: unknown) =>
      error instanceof RoundRefused && error.code === 'BUDGET_ESTIMATE_OVER_CEILING',
  )
  assert.equal(probe.seen.length, 0)
})

test('the round stops when the measured cost reaches the ceiling, keeping what already ran', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = spied(armOf('base', (q) => says(questionNumber(q))).target)
  await assert.rejects(
    runRound({
      ...base({ ceilingUsd: 0.3, perQuestionUsd: 0.01, cost: async () => 0.1 }),
      mastra,
      dataset: ds,
      arms: [only.target],
      baseline: armId('base'),
    }),
    (error: unknown) =>
      error instanceof RoundRefused &&
      error.code === 'BUDGET_REACHED' &&
      error.experimentIds.length === 1,
  )
  assert.equal(only.seen.length, 3)
  const set = await mastra.datasets.get({ id: ds.id })
  const { results } = await set.listExperimentResults({
    experimentId: must((await set.listExperiments()).experiments[0], 'experiment').id,
  })
  assert.equal(results.length, 3)
})

test('a null cost is reported as null, never as zero', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = armOf('base', (q) => says(questionNumber(q)))
  const report = await runRound({
    ...base({ cost: async () => null }),
    mastra,
    dataset: ds,
    arms: [only.target],
    baseline: armId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms[0]?.costUsd, null)
  assert.equal(report.arms[0]?.costPerCorrectUsd, null)
})

test('the cost of an arm sums what the traces priced and divides it by the right answers', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = armOf('base', (q) => says(questionNumber(q) <= 3 ? questionNumber(q) : 0))
  const report = await runRound({
    ...base({ cost: async () => 0.02 }),
    mastra,
    dataset: ds,
    arms: [only.target],
    baseline: armId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.ok(Math.abs((report.arms[0]?.costUsd ?? 0) - 0.12) < 1e-9)
  assert.ok(Math.abs((report.arms[0]?.costPerCorrectUsd ?? 0) - 0.04) < 1e-9)
})

test('a lake that is not ready keeps the round from starting', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const dead = spied(
    armOf('base', (q) => says(questionNumber(q)), scriptedLake({ kind: 'LAKE_NOT_READY' })).target,
  )
  await assert.rejects(
    runRound({ ...base(), mastra, dataset: ds, arms: [dead.target], baseline: armId('base') }),
    (error: unknown) => error instanceof RoundRefused && error.code === 'LAKE_NOT_READY',
  )
  assert.equal(dead.seen.length, 0)
})

test('a busy lake makes the arm wait and read again, and the question still counts', async () => {
  const { mastra, dataset: ds } = await freshMastra(dataset([item(1, { kind: 'count', value: 1 })]))
  const busy = armOf(
    'base',
    readsThenSays,
    scriptedLake((sql) =>
      sql === 'SELECT 1' && busyLeft-- > 0 ? { kind: 'BUSY', waitMs: 500 } : rows(['1']),
    ),
  )
  let busyLeft = 2
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [busy.target],
    baseline: armId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms[0]?.correct, 1)
  assert.equal(busy.waits.length, 2)
})

test('a deadline on the lake is a harness error of the question, neither right nor wrong', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const logged: string[] = []
  const slow = armOf(
    'base',
    readsThenSays,
    scriptedLake((sql) => (sql === 'SELECT 1' ? { kind: 'DEADLINE' } : rows(['1']))),
  )
  const report = await runRound({
    ...base({ log: (line: string) => logged.push(line) }),
    mastra,
    dataset: ds,
    arms: [slow.target],
    baseline: armId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms[0]?.answered, 0)
  assert.equal(report.arms[0]?.harnessErrors, 6)
  assert.equal(report.arms[0]?.correct, 0)
  assert.ok(logged.includes('HARNESS_ERROR DEADLINE g1.purchasing.late_lines.0001'))
})

test('without the receipt of the gold check on the lake the round does not start', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const probe = spied(armOf('base', (q) => says(questionNumber(q))).target)
  for (const receipts of [
    [],
    [receipt('g1-clean', { datasetDigest: 'f'.repeat(64) })],
    [
      receipt('g1-clean', {
        mismatches: [
          {
            externalId: ItemIdSchema.parse('g1.x.y.0001'),
            expected: { kind: 'count', value: 1 },
            got: [],
          },
        ],
      }),
    ],
    [receipt('other')],
  ]) {
    await assert.rejects(
      runRound({
        ...base(),
        mastra,
        dataset: { ...ds, receipts },
        arms: [probe.target],
        baseline: armId('base'),
      }),
      (error: unknown) =>
        error instanceof RoundRefused && error.code === 'GOLD_NOT_CHECKED_ON_LAKE',
    )
  }
  assert.equal(probe.seen.length, 0)
})

test('a ceiling or a price that is not a number never starts a round', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  for (const bad of [
    { ceilingUsd: Number.NaN },
    { perQuestionUsd: Number.NaN },
    { ceilingUsd: 0 },
  ]) {
    const probe = spied(armOf('base', (q) => says(questionNumber(q))).target)
    await assert.rejects(
      runRound({
        ...base(bad),
        mastra,
        dataset: ds,
        arms: [probe.target],
        baseline: armId('base'),
      }),
      (error: unknown) => error instanceof RoundRefused && error.code === 'BUDGET_NOT_A_NUMBER',
    )
    assert.equal(probe.seen.length, 0)
  }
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

test('the tool-error and tool-count checks are stored beside the answer and stay out of the verdict', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = armOf('base', (q) => says(questionNumber(q)))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [only.target],
    baseline: armId('base'),
  })
  assert.equal(report.kind, 'valid')
  const set = await mastra.datasets.get({ id: ds.id })
  const store = must(await mastra.getStorage()?.getStore('scores'), 'scores store')
  const ids = new Set<string>()
  for (const experiment of (await set.listExperiments()).experiments) {
    const { scores } = await store.listScoresByRunId({
      runId: experiment.id,
      pagination: { page: 0, perPage: false },
    })
    for (const score of scores) ids.add(score.scorerId)
  }
  assert.ok(ids.has('check-no-tool-errors'), [...ids].join())
  assert.ok(ids.has('check-max-tool-calls'), [...ids].join())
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
    modelId: 'claude-sonnet-4-5',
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

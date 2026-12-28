import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'
import { ItemIdSchema } from './dataset.ts'
import { ComparisonRefused, compareVariants } from './driver.ts'
import { must } from './must.ts'
import {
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
  variantId,
  variantOf,
} from './test-kit.ts'

// Mastra prints a failing model call with `console.error`; the 529 test makes the model fail on purpose.
const failed = mock.method(console, 'error', () => undefined)
after(() => {
  failed.mock.restore()
})

test('a round whose estimate passes the ceiling does not start', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const probe = spied(variantOf('base', (q) => says(questionNumber(q))).target)
  await assert.rejects(
    compareVariants({
      ...base({ ceilingUsd: 0.05, perQuestionUsd: 0.01 }),
      mastra,
      dataset: ds,
      variants: [probe.target],
      baseline: variantId('base'),
    }),
    (error: unknown) =>
      error instanceof ComparisonRefused && error.code === 'BUDGET_ESTIMATE_OVER_CEILING',
  )
  assert.equal(probe.seen.length, 0)
})

test('the round stops when the measured cost reaches the ceiling, keeping what already ran', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = spied(variantOf('base', (q) => says(questionNumber(q))).target)
  await assert.rejects(
    compareVariants({
      ...base({ ceilingUsd: 0.3, perQuestionUsd: 0.01, cost: async () => 0.1 }),
      mastra,
      dataset: ds,
      variants: [only.target],
      baseline: variantId('base'),
    }),
    (error: unknown) =>
      error instanceof ComparisonRefused &&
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
  const only = variantOf('base', (q) => says(questionNumber(q)))
  const report = await compareVariants({
    ...base({ cost: async () => null }),
    mastra,
    dataset: ds,
    variants: [only.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms[0]?.costUsd, null)
  assert.equal(report.arms[0]?.costPerCorrectUsd, null)
})

test('the cost of an arm sums what the traces priced and divides it by the right answers', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = variantOf('base', (q) => says(questionNumber(q) <= 3 ? questionNumber(q) : 0))
  const report = await compareVariants({
    ...base({ cost: async () => 0.02 }),
    mastra,
    dataset: ds,
    variants: [only.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.ok(Math.abs((report.arms[0]?.costUsd ?? 0) - 0.12) < 1e-9)
  assert.ok(Math.abs((report.arms[0]?.costPerCorrectUsd ?? 0) - 0.04) < 1e-9)
})

test('a lake that is not ready keeps the round from starting', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const dead = spied(
    variantOf('base', (q) => says(questionNumber(q)), scriptedLake({ kind: 'LAKE_NOT_READY' }))
      .target,
  )
  await assert.rejects(
    compareVariants({
      ...base(),
      mastra,
      dataset: ds,
      variants: [dead.target],
      baseline: variantId('base'),
    }),
    (error: unknown) => error instanceof ComparisonRefused && error.code === 'LAKE_NOT_READY',
  )
  assert.equal(dead.seen.length, 0)
})

test('a busy lake makes the arm wait and read again, and the question still counts', async () => {
  const { mastra, dataset: ds } = await freshMastra(dataset([item(1, { kind: 'count', value: 1 })]))
  const busy = variantOf(
    'base',
    readsThenSays,
    scriptedLake((sql) =>
      sql === 'SELECT 1' && busyLeft-- > 0 ? { kind: 'BUSY', waitMs: 500 } : rows(['1']),
    ),
  )
  let busyLeft = 2
  const report = await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [busy.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms[0]?.correct, 1)
  assert.equal(busy.waits.length, 2)
})

test('a deadline on the lake is a harness error of the question, neither right nor wrong', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const logged: string[] = []
  const slow = variantOf(
    'base',
    readsThenSays,
    scriptedLake((sql) => (sql === 'SELECT 1' ? { kind: 'DEADLINE' } : rows(['1']))),
  )
  const report = await compareVariants({
    ...base({ log: (line: string) => logged.push(line) }),
    mastra,
    dataset: ds,
    variants: [slow.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms[0]?.answered, 0)
  assert.equal(report.arms[0]?.harnessErrors, 6)
  assert.equal(report.arms[0]?.correct, 0)
  assert.ok(logged.includes('HARNESS_ERROR DEADLINE g1.purchasing.late_lines.0001'))
})

test('without the receipt of the gold check on the lake the round does not start', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const probe = spied(variantOf('base', (q) => says(questionNumber(q))).target)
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
      compareVariants({
        ...base(),
        mastra,
        dataset: { ...ds, receipts },
        variants: [probe.target],
        baseline: variantId('base'),
      }),
      (error: unknown) =>
        error instanceof ComparisonRefused && error.code === 'GOLD_NOT_CHECKED_ON_LAKE',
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
    const probe = spied(variantOf('base', (q) => says(questionNumber(q))).target)
    await assert.rejects(
      compareVariants({
        ...base(bad),
        mastra,
        dataset: ds,
        variants: [probe.target],
        baseline: variantId('base'),
      }),
      (error: unknown) =>
        error instanceof ComparisonRefused && error.code === 'BUDGET_NOT_A_NUMBER',
    )
    assert.equal(probe.seen.length, 0)
  }
})

test('the tool-error and tool-count checks are stored beside the answer and stay out of the verdict', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = variantOf('base', (q) => says(questionNumber(q)))
  const report = await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [only.target],
    baseline: variantId('base'),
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

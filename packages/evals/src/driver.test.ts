import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'
import { compareExperiments } from '@mastra/core/datasets'
import { compareVariants } from './driver.ts'
import { must } from './must.ts'
import type { ItemMarks } from './stats.ts'
import { nativeAverage } from './stats.ts'
import {
  base,
  dataset,
  freshMastra,
  item,
  questionNumber,
  says,
  six,
  spied,
  variantId,
  variantOf,
} from './test-kit.ts'

// Mastra prints a failing model call with `console.error`; these tests make the model fail on purpose.
const failed = mock.method(console, 'error', () => undefined)
after(() => {
  failed.mock.restore()
})

test('every question runs in a conversation and for a person of its own', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const a = spied(variantOf('base', (q) => says(questionNumber(q))).target)
  const b = spied(variantOf('arm', (q) => says(questionNumber(q))).target)
  await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [a.target, b.target],
    baseline: variantId('base'),
  })
  const all = [...a.seen, ...b.seen]
  assert.equal(all.length, 12)
  assert.equal(new Set(all.map((entry) => entry.threadId)).size, 12)
  assert.equal(new Set(all.map((entry) => entry.resourceId)).size, 12)
})

test('a 529 stays apart, the question is asked again and the second answer counts', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const logged: string[] = []
  const flaky = variantOf('base', (q, call) =>
    questionNumber(q) === 3 && call === 1 ? { fail: 529 } : says(questionNumber(q)),
  )
  const report = await compareVariants({
    ...base({ log: (line: string) => logged.push(line) }),
    mastra,
    dataset: ds,
    variants: [flaky.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  const [variantReport] = report.arms
  assert.equal(variantReport?.answered, 6)
  assert.equal(variantReport?.correct, 6)
  assert.equal(variantReport?.providerErrors, 0)
  assert.ok(logged.some((line) => line.startsWith('PROVIDER_ERROR PROVIDER_529')))
})

test('a provider error that stays is counted apart, never as a wrong answer, and leaves the pair out', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const down = variantOf('arm', (q) =>
    questionNumber(q) === 2 ? { fail: 529 } : says(questionNumber(q)),
  )
  const steady = variantOf('base', (q) => says(questionNumber(q) === 1 ? 99 : questionNumber(q)))
  const report = await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [steady.target, down.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'invalid')
  assert.equal(report.arms.find((entry) => entry.arm === 'arm')?.providerErrors, 1)
  assert.deepEqual(report.arms.find((entry) => entry.arm === 'arm')?.providerErrorCodes, {
    PROVIDER_529: 1,
  })
})

test('a round with more than 5% provider errors in an arm is invalid and has no comparison', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const down = variantOf('arm', () => ({ fail: 529 }))
  const steady = variantOf('base', (q) => says(questionNumber(q)))
  const report = await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [steady.target, down.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'invalid')
  assert.equal('pairs' in report, false)
})

test('one provider error in many questions stays under 5% and the round is valid, the pair left out', async () => {
  const items = Array.from({ length: 40 }, (_, i) => item(i + 1, { kind: 'count', value: i + 1 }))
  const { mastra, dataset: ds } = await freshMastra(dataset(items))
  const lost = variantOf('arm', (q) =>
    questionNumber(q) === 7 ? { fail: 529 } : says(questionNumber(q)),
  )
  const steady = variantOf('base', (q) => says(questionNumber(q) === 1 ? 0 : questionNumber(q)))
  const report = await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [steady.target, lost.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms.find((entry) => entry.arm === 'arm')?.providerErrors, 1)
  const pair = report.pairs[0]
  assert.equal(pair?.pairs, 39)
  assert.equal(pair?.mcnemar.onlyArm, 1)
})

test('the report pairs the arms, gives Wilson and names the trap of a wrong answer', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const good = variantOf('arm', (q) => says(questionNumber(q)))
  const naive = variantOf('base', (q) =>
    says(questionNumber(q) <= 3 ? questionNumber(q) + 100 : questionNumber(q)),
  )
  const report = await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [naive.target, good.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.deepEqual(
    report.arms.map((entry) => [entry.arm, entry.correct, entry.answered]),
    [
      ['base', 3, 6],
      ['arm', 6, 6],
    ],
  )
  assert.ok((report.arms[0]?.wilson95.low ?? 1) < 0.5)
  assert.equal(report.pairs[0]?.meanDiff, 0.5)
  assert.deepEqual(report.pairs[0]?.mcnemar, { onlyArm: 3, onlyBaseline: 0, p: 0.25 })
  assert.equal(report.failures.length, 3)
  assert.deepEqual([...new Set(report.failures.map((failure) => failure.trapId))], ['fan_out'])
  assert.deepEqual(report.byTrap, [
    { trapId: 'fan_out', description: 'joined orders and receipts', count: 3 },
  ])
  assert.deepEqual(report.heldOut[0]?.pairs, 0)
})

test("our mean on the questions without error equals Mastra's own average", async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const right = variantOf('arm', (q) => says(questionNumber(q)))
  const half = variantOf('base', (q) => says(questionNumber(q) % 2 === 0 ? questionNumber(q) : 0))
  const report = await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [half.target, right.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  const [first, second] = report.experimentIds
  const native = await compareExperiments(mastra, {
    experimentIdA: must(first, 'first experiment'),
    experimentIdB: must(second, 'second experiment'),
  })
  const stats = native.scorers.acerto
  assert.equal(stats?.statsA.avgScore, 0.5)
  assert.equal(stats?.statsB.avgScore, 1)
  const ours = new Map<string, ItemMarks>(
    [1, 2, 3, 4, 5, 6].map((n) => [`q${n}`, { cluster: `t${n}`, marks: [n % 2 === 0 ? 1 : 0] }]),
  )
  assert.equal(nativeAverage(ours), stats?.statsA.avgScore)
})

test('results are stored grouped by arm and repetition, and the wrong ones wait for review with the trap', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const good = variantOf('arm', (q) => says(questionNumber(q)))
  const naive = variantOf('base', (q) => says(questionNumber(q) === 1 ? 101 : questionNumber(q)))
  const report = await compareVariants({
    ...base({ attempts: 2 }),
    mastra,
    dataset: ds,
    variants: [naive.target, good.target],
    baseline: variantId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.experimentIds.length, 4)
  const set = await mastra.datasets.get({ id: ds.id })
  const stored = await Promise.all(
    report.experimentIds.map((experimentId) => set.getExperiment({ experimentId })),
  )
  const groups = stored.map((experiment) => [
    experiment?.variantId,
    experiment?.trialIndex,
    experiment?.experimentSetId,
    experiment?.status,
  ])
  assert.deepEqual(groups, [
    ['base', 0, 'set1', 'completed'],
    ['base', 1, 'set1', 'completed'],
    ['arm', 0, 'set1', 'completed'],
    ['arm', 1, 'set1', 'completed'],
  ])
  assert.equal(stored[0]?.provenance?.sourceVersion, 'abc')
  const waiting = await set.listExperimentResults({
    experimentId: must(report.experimentIds[0], 'first experiment'),
    status: 'needs-review',
  })
  assert.equal(waiting.results.length, 1)
  assert.deepEqual(waiting.results[0]?.tags, ['fan_out'])
  assert.equal(report.arms.find((entry) => entry.arm === 'base')?.passK?.of, 6)
})

test('a caller fixes the experiment ids, one per arm, grouped under the set', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const report = await compareVariants({
    ...base({ experimentIdOf: (variant: string) => `cmp1.${variant}` }),
    mastra,
    dataset: ds,
    variants: [
      variantOf('base', (q) => says(questionNumber(q))).target,
      variantOf('arm', (q) => says(questionNumber(q))).target,
    ],
    baseline: variantId('base'),
  })
  assert.deepEqual(report.experimentIds, ['cmp1.base', 'cmp1.arm'])
  const held = await mastra.datasets.get({ id: ds.id })
  const { experiments } = await held.listExperiments({ comparisonId: 'set1' })
  assert.deepEqual(experiments.map((entry) => entry.id).sort(), ['cmp1.arm', 'cmp1.base'])
})

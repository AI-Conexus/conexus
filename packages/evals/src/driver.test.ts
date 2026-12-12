import assert from 'node:assert/strict'
import { test } from 'node:test'
import { compareExperiments } from '@mastra/core/datasets'
import { RoundRefused, runRound } from './driver.ts'
import { nativeAverage } from './stats.ts'
import type { ArmId } from './targets.ts'
import type { ModelTurn } from './test-kit.ts'
import {
  armOf,
  dataset,
  freshMastra,
  item,
  receipt,
  rows,
  scriptedLake,
  spied,
} from './test-kit.ts'

const arm = (id: string) => id as ArmId
const number = (question: string) => Number(question.replace('question ', ''))
const says = (value: number): ModelTurn => ({ text: `Resposta: ${value}` })

/** Six counting questions, gold n for question n; trap: the naive value of every question is n + 100. */
const six = () =>
  dataset(
    [1, 2, 3, 4, 5, 6].map((n) => item(n, { kind: 'count', value: n }, { trapValue: n + 100 })),
  )

const provenance = { source: 'local', sourceId: 'g1-v1-seed1', sourceVersion: 'abc' } as const
const quiet = () => undefined

function base(overrides: Record<string, unknown> = {}) {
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

test('every question runs in a conversation and for a person of its own', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const a = spied(armOf('base', (q) => says(number(q))).target)
  const b = spied(armOf('arm', (q) => says(number(q))).target)
  await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [a.target, b.target],
    baseline: arm('base'),
  })
  const all = [...a.seen, ...b.seen]
  assert.equal(all.length, 12)
  assert.equal(new Set(all.map((entry) => entry.threadId)).size, 12)
  assert.equal(new Set(all.map((entry) => entry.resourceId)).size, 12)
})

test('a 529 stays apart, the question is asked again and the second answer counts', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const logged: string[] = []
  const flaky = armOf('base', (q, call) =>
    number(q) === 3 && call === 1 ? { fail: 529 } : says(number(q)),
  )
  const report = await runRound({
    ...base({ log: (line: string) => logged.push(line) }),
    mastra,
    dataset: ds,
    arms: [flaky.target],
    baseline: arm('base'),
  })
  assert.equal(report.kind, 'valid')
  const [armReport] = report.arms
  assert.equal(armReport?.answered, 6)
  assert.equal(armReport?.correct, 6)
  assert.equal(armReport?.providerErrors, 0)
  assert.ok(logged.some((line) => line.startsWith('PROVIDER_ERROR PROVIDER_529')))
})

test('a provider error that stays is counted apart, never as a wrong answer, and leaves the pair out', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const down = armOf('arm', (q) => (number(q) === 2 ? { fail: 529 } : says(number(q))))
  const steady = armOf('base', (q) => says(number(q) === 1 ? 99 : number(q)))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [steady.target, down.target],
    baseline: arm('base'),
  })
  assert.equal(report.kind, 'invalid')
  assert.equal(report.arms.find((entry) => entry.arm === 'arm')?.providerErrors, 1)
  assert.deepEqual(report.arms.find((entry) => entry.arm === 'arm')?.providerErrorCodes, {
    PROVIDER_529: 1,
  })
})

test('a round with more than 5% provider errors in an arm is invalid and has no comparison', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const down = armOf('arm', () => ({ fail: 529 }))
  const steady = armOf('base', (q) => says(number(q)))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [steady.target, down.target],
    baseline: arm('base'),
  })
  assert.equal(report.kind, 'invalid')
  assert.equal('pairs' in report, false)
})

test('one provider error in many questions stays under 5% and the round is valid, the pair left out', async () => {
  const items = Array.from({ length: 40 }, (_, i) => item(i + 1, { kind: 'count', value: i + 1 }))
  const { mastra, dataset: ds } = await freshMastra(dataset(items))
  const lost = armOf('arm', (q) => (number(q) === 7 ? { fail: 529 } : says(number(q))))
  const steady = armOf('base', (q) => says(number(q) === 1 ? 0 : number(q)))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [steady.target, lost.target],
    baseline: arm('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms.find((entry) => entry.arm === 'arm')?.providerErrors, 1)
  const pair = report.pairs[0]
  assert.equal(pair?.pairs, 39)
  assert.equal(pair?.mcnemar.onlyArm, 1)
})

test('the report pairs the arms, gives Wilson and names the trap of a wrong answer', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const good = armOf('arm', (q) => says(number(q)))
  const naive = armOf('base', (q) => says(number(q) <= 3 ? number(q) + 100 : number(q)))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [naive.target, good.target],
    baseline: arm('base'),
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
  const right = armOf('arm', (q) => says(number(q)))
  const half = armOf('base', (q) => says(number(q) % 2 === 0 ? number(q) : 0))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [half.target, right.target],
    baseline: arm('base'),
  })
  assert.equal(report.kind, 'valid')
  const [first, second] = report.experimentIds
  const native = await compareExperiments(mastra, {
    experimentIdA: first as string,
    experimentIdB: second as string,
  })
  const stats = native.scorers.acerto
  assert.equal(stats?.statsA.avgScore, 0.5)
  assert.equal(stats?.statsB.avgScore, 1)
  const ours = new Map(
    [1, 2, 3, 4, 5, 6].map((n) => [
      `q${n}`,
      { cluster: `t${n}`, marks: [(n % 2 === 0 ? 1 : 0) as 0 | 1] },
    ]),
  )
  assert.equal(nativeAverage(ours), stats?.statsA.avgScore)
})

test('results are stored grouped by arm and repetition, and the wrong ones wait for review with the trap', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const good = armOf('arm', (q) => says(number(q)))
  const naive = armOf('base', (q) => says(number(q) === 1 ? 101 : number(q)))
  const report = await runRound({
    ...base({ attempts: 2 }),
    mastra,
    dataset: ds,
    arms: [naive.target, good.target],
    baseline: arm('base'),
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
    experimentId: report.experimentIds[0] as string,
    status: 'needs-review',
  })
  assert.equal(waiting.results.length, 1)
  assert.deepEqual(waiting.results[0]?.tags, ['fan_out'])
  assert.equal(report.arms.find((entry) => entry.arm === 'base')?.passK?.of, 6)
})

test('a round whose estimate passes the ceiling does not start', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const probe = spied(armOf('base', (q) => says(number(q))).target)
  await assert.rejects(
    runRound({
      ...base({ ceilingUsd: 0.05, perQuestionUsd: 0.01 }),
      mastra,
      dataset: ds,
      arms: [probe.target],
      baseline: arm('base'),
    }),
    (error: unknown) =>
      error instanceof RoundRefused && error.code === 'BUDGET_ESTIMATE_OVER_CEILING',
  )
  assert.equal(probe.seen.length, 0)
})

test('the round stops when the measured cost reaches the ceiling, keeping what already ran', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = spied(armOf('base', (q) => says(number(q))).target)
  await assert.rejects(
    runRound({
      ...base({ ceilingUsd: 0.3, perQuestionUsd: 0.01, cost: async () => 0.1 }),
      mastra,
      dataset: ds,
      arms: [only.target],
      baseline: arm('base'),
    }),
    (error: unknown) =>
      error instanceof RoundRefused &&
      error.code === 'BUDGET_REACHED' &&
      error.experimentIds.length === 1,
  )
  assert.equal(only.seen.length, 3)
  const set = await mastra.datasets.get({ id: ds.id })
  const { results } = await set.listExperimentResults({
    experimentId: (await set.listExperiments()).experiments[0]?.id as string,
  })
  assert.equal(results.length, 3)
})

test('a null cost is reported as null, never as zero', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = armOf('base', (q) => says(number(q)))
  const report = await runRound({
    ...base({ cost: async () => null }),
    mastra,
    dataset: ds,
    arms: [only.target],
    baseline: arm('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms[0]?.costUsd, null)
  assert.equal(report.arms[0]?.costPerCorrectUsd, null)
})

test('the cost of an arm sums what the traces priced and divides it by the right answers', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const only = armOf('base', (q) => says(number(q) <= 3 ? number(q) : 0))
  const report = await runRound({
    ...base({ cost: async () => 0.02 }),
    mastra,
    dataset: ds,
    arms: [only.target],
    baseline: arm('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.ok(Math.abs((report.arms[0]?.costUsd ?? 0) - 0.12) < 1e-9)
  assert.ok(Math.abs((report.arms[0]?.costPerCorrectUsd ?? 0) - 0.04) < 1e-9)
})

test('a lake that is not ready keeps the round from starting', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const dead = spied(
    armOf('base', (q) => says(number(q)), scriptedLake({ kind: 'LAKE_NOT_READY' })).target,
  )
  await assert.rejects(
    runRound({ ...base(), mastra, dataset: ds, arms: [dead.target], baseline: arm('base') }),
    (error: unknown) => error instanceof RoundRefused && error.code === 'LAKE_NOT_READY',
  )
  assert.equal(dead.seen.length, 0)
})

const readsThenSays = (q: string, call: number): ModelTurn =>
  call === 1
    ? { tool: 'data_read', input: { sql: 'SELECT 1' }, then: `Resposta: ${number(q)}` }
    : says(number(q))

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
    baseline: arm('base'),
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
    baseline: arm('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms[0]?.answered, 0)
  assert.equal(report.arms[0]?.harnessErrors, 6)
  assert.equal(report.arms[0]?.correct, 0)
  assert.ok(logged.includes('HARNESS_ERROR DEADLINE g1.purchasing.late_lines.0001'))
})

test('without the receipt of the gold check on the lake the round does not start', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const probe = spied(armOf('base', (q) => says(number(q))).target)
  for (const receipts of [
    [],
    [receipt('g1-clean', { datasetDigest: 'f'.repeat(64) })],
    [
      receipt('g1-clean', {
        mismatches: [
          { externalId: 'g1.x.y.0001' as never, expected: { kind: 'count', value: 1 }, got: [] },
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
        baseline: arm('base'),
      }),
      (error: unknown) =>
        error instanceof RoundRefused && error.code === 'GOLD_NOT_CHECKED_ON_LAKE',
    )
  }
  assert.equal(probe.seen.length, 0)
})

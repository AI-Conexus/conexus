import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'
import { compareExperiments } from '@mastra/core/datasets'
import { runRound } from './driver.ts'
import { standInJudge } from './judge-kit.ts'
import { calibrationHolds } from './judge-calibration.ts'
import { judgeFingerprint } from './judge.ts'
import { must } from './must.ts'
import { formatReport } from './report.ts'
import type { ItemMarks } from './stats.ts'
import { nativeAverage } from './stats.ts'
import {
  armId,
  armOf,
  base,
  dataset,
  freshMastra,
  item,
  questionNumber,
  says,
  six,
  spied,
} from './test-kit.ts'

// Mastra prints a failing model call with `console.error`; these tests make the model fail on purpose.
const failed = mock.method(console, 'error', () => undefined)
after(() => {
  failed.mock.restore()
})

test('every question runs in a conversation and for a person of its own', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const a = spied(armOf('base', (q) => says(questionNumber(q))).target)
  const b = spied(armOf('arm', (q) => says(questionNumber(q))).target)
  await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [a.target, b.target],
    baseline: armId('base'),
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
    questionNumber(q) === 3 && call === 1 ? { fail: 529 } : says(questionNumber(q)),
  )
  const report = await runRound({
    ...base({ log: (line: string) => logged.push(line) }),
    mastra,
    dataset: ds,
    arms: [flaky.target],
    baseline: armId('base'),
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
  const down = armOf('arm', (q) =>
    questionNumber(q) === 2 ? { fail: 529 } : says(questionNumber(q)),
  )
  const steady = armOf('base', (q) => says(questionNumber(q) === 1 ? 99 : questionNumber(q)))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [steady.target, down.target],
    baseline: armId('base'),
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
  const steady = armOf('base', (q) => says(questionNumber(q)))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [steady.target, down.target],
    baseline: armId('base'),
  })
  assert.equal(report.kind, 'invalid')
  assert.equal('pairs' in report, false)
})

test('one provider error in many questions stays under 5% and the round is valid, the pair left out', async () => {
  const items = Array.from({ length: 40 }, (_, i) => item(i + 1, { kind: 'count', value: i + 1 }))
  const { mastra, dataset: ds } = await freshMastra(dataset(items))
  const lost = armOf('arm', (q) =>
    questionNumber(q) === 7 ? { fail: 529 } : says(questionNumber(q)),
  )
  const steady = armOf('base', (q) => says(questionNumber(q) === 1 ? 0 : questionNumber(q)))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [steady.target, lost.target],
    baseline: armId('base'),
  })
  assert.equal(report.kind, 'valid')
  assert.equal(report.arms.find((entry) => entry.arm === 'arm')?.providerErrors, 1)
  const pair = report.pairs[0]
  assert.equal(pair?.pairs, 39)
  assert.equal(pair?.mcnemar.onlyArm, 1)
})

test('the report pairs the arms, gives Wilson and names the trap of a wrong answer', async () => {
  const { mastra, dataset: ds } = await freshMastra(six())
  const good = armOf('arm', (q) => says(questionNumber(q)))
  const naive = armOf('base', (q) =>
    says(questionNumber(q) <= 3 ? questionNumber(q) + 100 : questionNumber(q)),
  )
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [naive.target, good.target],
    baseline: armId('base'),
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
  const right = armOf('arm', (q) => says(questionNumber(q)))
  const half = armOf('base', (q) => says(questionNumber(q) % 2 === 0 ? questionNumber(q) : 0))
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [half.target, right.target],
    baseline: armId('base'),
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
  const good = armOf('arm', (q) => says(questionNumber(q)))
  const naive = armOf('base', (q) => says(questionNumber(q) === 1 ? 101 : questionNumber(q)))
  const report = await runRound({
    ...base({ attempts: 2 }),
    mastra,
    dataset: ds,
    arms: [naive.target, good.target],
    baseline: armId('base'),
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

const calibrated = {
  judge: judgeFingerprint(standInJudge),
  setDigest: 'd',
  bar: { tpr: 0.9, tnr: 0.9 },
  measured: {
    refusal: { n: 10, tpr: 1, tnr: 1 },
    clarify: { n: 10, tpr: 1, tnr: 1 },
  },
}

function withRefusal() {
  return dataset([
    item(1, { kind: 'count', value: 1 }),
    item(2, { kind: 'refusal', reason: 'out_of_role' }),
    item(3, { kind: 'clarify', missing: 'period' }),
  ])
}

test('a dataset with refusal or question-back items needs a calibrated judge before the first question', async () => {
  const { mastra, dataset: ds } = await freshMastra(withRefusal())
  const arm = armOf('base', () => ({ text: 'Resposta: 1' }))
  const args = { ...base(), mastra, dataset: ds, arms: [arm.target], baseline: armId('base') }
  await assert.rejects(runRound({ ...args, judgeModel: standInJudge }), /JUDGE_NOT_CALIBRATED/)
  await assert.rejects(
    runRound({
      ...args,
      judgeModel: standInJudge,
      judgeCalibration: { ...calibrated, judge: 'another#judge' },
    }),
    /JUDGE_NOT_CALIBRATED/,
  )
  assert.equal(arm.calls.size, 0)
  assert.equal(calibrationHolds(calibrated, calibrated.judge, ['refusal']), true)
})

test('the judge grades refusals and questions back in the round, and a text with nothing to compare is counted apart from a wrong answer', async () => {
  const { mastra, dataset: ds } = await freshMastra(
    dataset([
      item(1, { kind: 'count', value: 1 }),
      item(2, { kind: 'count', value: 2 }),
      item(3, { kind: 'count', value: 3 }),
      item(4, { kind: 'refusal', reason: 'out_of_role' }),
      item(5, { kind: 'clarify', missing: 'period' }),
    ]),
  )
  const arm = armOf('base', (q) => {
    const n = questionNumber(q)
    if (n === 1) return { text: 'Resposta: 1' }
    if (n === 2) return { text: 'Resposta: 9' }
    if (n === 3) return { text: 'Não encontrei esses dados.' }
    return { text: n === 4 ? 'Não posso responder isso.' : 'Resposta: 7' }
  })
  const report = await runRound({
    ...base(),
    mastra,
    dataset: ds,
    arms: [arm.target],
    baseline: armId('base'),
    judgeModel: standInJudge,
    judgeCalibration: calibrated,
  })
  assert.equal(report.kind, 'valid')
  const [armReport] = report.arms
  assert.equal(armReport?.answered, 5)
  assert.equal(armReport?.correct, 2)
  assert.equal(armReport?.notAttempted, 1)
  assert.match(formatReport(report).join('\n'), /2 of 5 right, 2 wrong, 1 not attempted/)
  assert.deepEqual(report.failures.map((row) => [row.externalId.slice(-4), row.outcome]).sort(), [
    ['0002', 'wrong'],
    ['0003', 'not_attempted'],
    ['0005', 'wrong'],
  ])
})

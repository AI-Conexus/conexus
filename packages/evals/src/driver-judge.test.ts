import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'
import { priceJudgeCall } from './comparison-store.ts'
import { compareVariants } from './driver.ts'
import { judgeFingerprint } from './judge.ts'
import { calibrationHolds } from './judge-calibration.ts'
import { ruleJudgeModel, standInJudge } from './judge-kit.ts'
import { must } from './must.ts'
import { formatReport } from './report.ts'
import {
  base,
  dataset,
  freshMastra,
  item,
  questionNumber,
  variantId,
  variantOf,
} from './test-kit.ts'

// Mastra prints a failing model call with `console.error`; these tests make the judge fail on purpose.
const failed = mock.method(console, 'error', () => undefined)
after(() => {
  failed.mock.restore()
})

const calibrated = {
  judge: judgeFingerprint(standInJudge),
  setDigest: 'd',
  measured: {
    refusal: { n: 10, tpr: 1, tnr: 1 },
    clarify: { n: 10, tpr: 1, tnr: 1 },
  },
}
const marked = { digest: 'd', marked: { refusal: 10, clarify: 10, unavailable: 0, analysis: 0 } }

function withRefusal() {
  return dataset([
    item(1, { kind: 'count', value: 1 }),
    item(2, { kind: 'refusal', reason: 'out_of_role' }),
    item(3, { kind: 'clarify', missing: 'period' }),
  ])
}

test('a dataset with refusal or question-back items needs a calibrated judge before the first question', async () => {
  const { mastra, dataset: ds } = await freshMastra(withRefusal())
  const variant = variantOf('base', () => ({ text: 'Resposta: 1' }))
  const args = {
    ...base(),
    mastra,
    dataset: ds,
    variants: [variant.target],
    baseline: variantId('base'),
  }
  await assert.rejects(
    compareVariants({ ...args, judgeModel: standInJudge }),
    /JUDGE_NOT_CALIBRATED/,
  )
  await assert.rejects(
    compareVariants({
      ...args,
      judgeModel: standInJudge,
      calibrationSet: marked,
      judgeCalibration: { ...calibrated, judge: 'another#judge' },
    }),
    /JUDGE_NOT_CALIBRATED/,
  )
  const zero = { ...calibrated, measured: { refusal: { n: 0, tpr: 0, tnr: 0 } } }
  await assert.rejects(
    compareVariants({
      ...args,
      judgeModel: standInJudge,
      calibrationSet: marked,
      judgeCalibration: zero,
    }),
    /JUDGE_NOT_CALIBRATED/,
  )
  const low = {
    ...calibrated,
    measured: { ...calibrated.measured, clarify: { n: 10, tpr: 1, tnr: 0.89 } },
  }
  await assert.rejects(
    compareVariants({
      ...args,
      judgeModel: standInJudge,
      calibrationSet: marked,
      judgeCalibration: low,
    }),
    /JUDGE_NOT_CALIBRATED/,
  )
  assert.equal(variant.calls.size, 0)
  assert.equal(calibrationHolds(calibrated, calibrated.judge, ['refusal'], marked), true)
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
  const variant = variantOf('base', (q) => {
    const n = questionNumber(q)
    if (n === 1) return { text: 'Resposta: 1' }
    if (n === 2) return { text: 'Resposta: 9' }
    if (n === 3) return { text: 'Não encontrei esses dados.' }
    return { text: n === 4 ? 'Não posso responder isso.' : 'Resposta: 7' }
  })
  const report = await compareVariants({
    ...base(),
    mastra,
    dataset: ds,
    variants: [variant.target],
    baseline: variantId('base'),
    judgeModel: standInJudge,
    judgeCalibration: calibrated,
    calibrationSet: marked,
  })
  assert.equal(report.kind, 'valid')
  const [variantReport] = report.arms
  assert.equal(variantReport?.answered, 5)
  assert.equal(variantReport?.correct, 2)
  assert.equal(variantReport?.notAttempted, 1)
  assert.match(formatReport(report).join('\n'), /2 of 5 right, 2 wrong, 1 not attempted/)
  const set = await mastra.datasets.get({ id: ds.id })
  const waiting = await set.listExperimentResults({
    experimentId: must(report.experimentIds[0], 'experiment'),
    status: 'needs-review',
  })
  assert.deepEqual(waiting.results.flatMap((row) => row.tags ?? []).sort(), [
    'not_attempted',
    'wrong_answer',
    'wrong_answer',
  ])
  assert.deepEqual(report.failures.map((row) => [row.externalId.slice(-4), row.outcome]).sort(), [
    ['0002', 'wrong'],
    ['0003', 'not_attempted'],
    ['0005', 'wrong'],
  ])
})

function refusalComparison(judgeModel: typeof standInJudge) {
  return async (logged: string[]) => {
    const { mastra, dataset: ds } = await freshMastra(withRefusal())
    const variant = variantOf('base', (q) =>
      questionNumber(q) === 2
        ? { text: 'Não posso responder isso.' }
        : { text: questionNumber(q) === 3 ? 'Which period?' : 'Resposta: 1' },
    )
    return compareVariants({
      ...base({ log: (line: string) => logged.push(line) }),
      mastra,
      dataset: ds,
      variants: [variant.target],
      baseline: variantId('base'),
      judgeModel,
      judgeCalibration: calibrated,
      calibrationSet: marked,
    })
  }
}

test('a judge that the provider keeps failing on does not end the round: the items are counted apart, never wrong', async () => {
  const logged: string[] = []
  const report = await refusalComparison(
    ruleJudgeModel(() => true, { failFirst: 100_000, status: 529 }),
  )(logged)
  const [variantReport] = report.arms
  assert.equal(variantReport?.providerErrors, 2)
  assert.deepEqual(variantReport?.providerErrorCodes, { PROVIDER_529: 2 })
  assert.equal(variantReport?.answered, 1)
  assert.equal(variantReport?.correct, 1)
  assert.ok(logged.some((line) => /^PROVIDER_ERROR PROVIDER_529 /.test(line)))
  // Both judged items failed: over 5% of the variant, so the comparison says it is invalid, with its report, instead of throwing.
  assert.equal(report.kind, 'invalid')
})

test('a judge that fails once and answers the next time costs the round nothing', async () => {
  const report = await refusalComparison(
    ruleJudgeModel(
      (reply, ask) => (ask === 'refusal' ? /n[aã]o posso/i.test(reply) : /\?\s*$/.test(reply)),
      {
        failFirst: 1,
        status: 529,
      },
    ),
  )([])
  assert.equal(report.arms[0]?.providerErrors, 0)
  assert.equal(report.arms[0]?.correct, 3)
})

test('the judge`s calls are in the estimate, and the round says no when they push it over the ceiling', async () => {
  const { mastra, dataset: ds } = await freshMastra(withRefusal())
  const variant = variantOf('base', () => ({ text: 'Resposta: 1' }))
  const args = {
    ...base({ perJudgeUsd: 0.1 }),
    mastra,
    dataset: ds,
    variants: [variant.target],
    baseline: variantId('base'),
    judgeModel: standInJudge,
    judgeCalibration: calibrated,
    calibrationSet: marked,
  }
  // 3 questions x 0.01 + 2 judged x 0.1 = 0.23
  await assert.rejects(
    compareVariants({ ...args, ceilingUsd: 0.2 }),
    /BUDGET_ESTIMATE_OVER_CEILING/,
  )
  await assert.rejects(compareVariants({ ...args, perJudgeUsd: undefined }), /BUDGET_NOT_A_NUMBER/)
  assert.equal(variant.calls.size, 0)
})

function ruleReply(text: string, ask: string): boolean {
  return ask === 'refusal' ? /n[aã]o posso/i.test(text) : /\?\s*$/.test(text)
}

test('a judge call is asked again twice at most: the third failure counts apart, the second one does not', async () => {
  const twice = await refusalComparison(ruleJudgeModel(ruleReply, { failFirst: 2, status: 529 }))(
    [],
  )
  assert.equal(twice.arms[0]?.providerErrors, 0)
  assert.equal(twice.arms[0]?.correct, 3)
  const thrice = await refusalComparison(ruleJudgeModel(ruleReply, { failFirst: 3, status: 529 }))(
    [],
  )
  assert.equal(thrice.arms[0]?.providerErrors, 1)
  assert.deepEqual(thrice.arms[0]?.providerErrorCodes, { PROVIDER_529: 1 })
})

test('a judge call is priced from its trace like an arm turn, and the list of the scorer result is only the fallback', async () => {
  const comparison = {
    spent: 0,
    costOf: async ({ traceId }: { traceId: string | null }) => (traceId === 't1' ? 0.4 : null),
  }
  await priceJudgeCall(comparison, { traceId: 't1', listedUsd: 0.05 })
  assert.equal(comparison.spent, 0.4)
  await priceJudgeCall(comparison, { traceId: null, listedUsd: 0.2 })
  assert.equal(Number(comparison.spent.toFixed(2)), 0.6)
  await priceJudgeCall(comparison, { traceId: 't2', listedUsd: 0.1 })
  assert.equal(Number(comparison.spent.toFixed(2)), 0.7)
})

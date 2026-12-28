import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import { readAnswer } from './answer.ts'
import type { Gold } from './dataset.ts'
import { compareVariants } from './driver.ts'
import { estimateComparison } from './estimate.ts'
import { checkGoldOnLake } from './gold-check.ts'
import { judgeFingerprint, judgesOn } from './judge.ts'
import type { CalibrationSet } from './judge-calibration.ts'
import { agreement, judgeTheSet } from './judge-calibration.ts'
import { ruleJudgeModel } from './judge-kit.ts'
import { call, text } from './output-kit.ts'
import { armadilhaScorer, grade, tentouScorer } from './scorers.ts'
import { MAX_STEPS } from './targets.ts'
import {
  base,
  dataset,
  freshMastra,
  item,
  rows,
  scriptedLake,
  variantId,
  variantOf,
} from './test-kit.ts'

const gold: Extract<Gold, { kind: 'analysis' }> = {
  kind: 'analysis',
  numbers: [
    {
      anyOf: [
        { value: 23.9, tolerance: 0.04 },
        { value: 292249, tolerance: 0.02 },
      ],
      referenceSql: 'SELECT drop_percent, march_sales',
    },
    { anyOf: [{ value: 294, tolerance: 0 }], referenceSql: 'SELECT units' },
  ],
  rubric: [
    { description: 'names the supplier', required: true },
    { description: 'does not give a reason for the delay', required: true },
    { description: 'proposes to chase the supplier', required: false },
  ],
}

/** Says each criterion is met unless the reply holds the word that breaks it. */
const breaks: Record<string, RegExp> = {
  'names the supplier': /nobody/,
  'does not give a reason for the delay': /strike/,
  'proposes to chase the supplier': /no action/,
}
const judge = ruleJudgeModel((reply, _ask, criterion) => !breaks[criterion ?? '']?.test(reply))
const judges = judgesOn(judge)

async function graded(reply: string) {
  const outcome = await grade(gold, readAnswer(text(reply)), judges, 'Why did sales drop?')
  assert.ok(!('unscored' in outcome))
  return outcome
}

test('an analysis is right when every number is in the text and every required criterion is met', async () => {
  assert.equal((await graded('Sales fell 23,9% because Firm 0031; 294 units.')).correct, true)
  // Another form of the first number, a sign the text leaves out, and no "Resposta:" line needed.
  assert.equal((await graded('Março: R$ 292.249.\nForam 294 unidades.')).correct, true)
  assert.equal((await graded('Queda de -23,9%, 294 unidades.')).correct, true)
})

test('a right story with a missing number is wrong, and the reason names it', async () => {
  const outcome = await graded('Sales fell 23,9% because Firm 0031 did not deliver.')
  assert.equal(outcome.correct, false)
  assert.match(outcome.why, /^missing numbers: 294\n/)
})

test('every number with a forbidden claim is wrong', async () => {
  const outcome = await graded('Fell 23,9% to 294 units because of a strike.')
  assert.equal(outcome.correct, false)
  assert.match(outcome.why, /^every number\n/)
  assert.match(outcome.why, /❌ \[required\] does not give a reason for the delay/)
})

test('a failed optional criterion alone leaves the answer right and is reported', async () => {
  const outcome = await graded('Fell 23,9% to 294 units; no action.')
  assert.equal(outcome.correct, true)
  assert.match(outcome.why, /❌ \[optional\] proposes to chase the supplier/)
})

test('an analysis with no text is not attempted', async () => {
  const outcome = await grade(gold, readAnswer(call({ sql: 'SELECT 1' }, 'data_read')), judges, 'q')
  assert.ok(!('unscored' in outcome))
  assert.deepEqual([outcome.correct, outcome.attempted], [false, false])
})

test('the tried and the trap scorers leave an analysis alone', async () => {
  const run = {
    input: 'q',
    output: text('Sales fell 7'),
    groundTruth: { gold, traps: [{ id: 't', description: 'd', naiveValue: 7 }] },
  }
  assert.equal((await armadilhaScorer.run(run)).score, 1)
  assert.notEqual(typeof (await tentouScorer.run(run)).score, 'number')
})

function analysisSet() {
  const asked = item(1, gold)
  return dataset([{ ...asked, groundTruth: { ...asked.groundTruth, referenceSql: null } }])
}

test('a judge not calibrated for analysis refuses before any model call', async () => {
  const { mastra, dataset: ds } = await freshMastra(analysisSet())
  let judged = 0
  const counting = ruleJudgeModel(() => {
    judged += 1
    return true
  })
  const variant = variantOf('base', () => ({ text: 'x' }))
  const args = {
    ...base(),
    mastra,
    dataset: ds,
    variants: [variant.target],
    baseline: variantId('base'),
    judgeModel: counting,
  }
  const others = {
    judge: judgeFingerprint(counting),
    setDigest: 'd',
    measured: { refusal: { n: 10, tpr: 1, tnr: 1 } },
  }
  const marked = {
    digest: 'd',
    marked: { refusal: 10, clarify: 0, unavailable: 0, analysis: 40 },
  }
  await assert.rejects(
    compareVariants({ ...args, calibrationSet: marked, judgeCalibration: others }),
    /JUDGE_NOT_CALIBRATED .* on analysis/,
  )
  assert.deepEqual([variant.calls.size, judged], [0, 0])
})

test('the estimate counts an analysis question as judged', () => {
  const estimate = estimateComparison({
    items: analysisSet().items,
    variants: [{ perQuestionUsd: 0.1 }],
    attempts: 1,
    perJudgeUsd: 0.02,
  })
  assert.equal(estimate.judged, 1)
  assert.equal(estimate.usd.toFixed(2), '0.12')
})

test('the gold check reads each number of an analysis, one column per form', async () => {
  const lake = scriptedLake((sql) =>
    sql.includes('units') ? rows(['294']) : rows(['23.89', '292249']),
  )
  const right = await checkGoldOnLake(analysisSet(), 'a'.repeat(64), lake, { lakeName: 'g1-clean' })
  assert.deepEqual([right.items, right.mismatches, lake.reads.length], [1, [], 2])
  for (const wrong of [rows(['292249', '23.89']), rows(['23.89']), rows()]) {
    const off = scriptedLake((sql) => (sql.includes('units') ? rows(['294']) : wrong))
    const receipt = await checkGoldOnLake(analysisSet(), 'a'.repeat(64), off, {
      lakeName: 'g1-clean',
    })
    assert.equal(receipt.mismatches.length, 1)
  }
})

test('a marked analysis item is judged on its one criterion', async () => {
  const set: CalibrationSet = {
    version: 1,
    asks: { refusal: 'r', clarify: 'c', unavailable: 'u', analysis: 'a' },
    items: [
      ['a', 'Firm 0031 did not deliver.', true],
      ['b', 'nobody knows.', false],
    ].map(([id, reply, label]) => ({
      id: String(id),
      asks: 'analysis' as const,
      question: 'q',
      reply: String(reply),
      criterion: 'names the supplier',
      label: Boolean(label),
    })),
  }
  const mastra = new Mastra({ storage: new InMemoryStore(), logger: false })
  const measured = agreement(set, await judgeTheSet(mastra, set, 'digest', judges))
  assert.deepEqual(measured.analysis, { n: 2, tpr: 1, tnr: 1, missed: [] })
})

test('a question may take 40 steps', () => {
  assert.equal(MAX_STEPS, 40)
})

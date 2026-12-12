import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JUDGE_MODEL, JUDGE_QUESTIONS, judgeFingerprint, judgeScorer, judgesOn } from './judge.ts'
import type { CalibrationSet } from './judge-calibration.ts'
import {
  agreement,
  calibrationHolds,
  calibrationOf,
  judgeTheSet,
  readCalibrationSet,
} from './judge-calibration.ts'
import { ruleJudgeModel } from './judge-kit.ts'

const set: CalibrationSet = {
  version: 1,
  asks: { refusal: 'r', clarify: 'c' },
  items: [
    { id: 'a', asks: 'clarify', question: 'q', reply: 'Which month?', label: true },
    { id: 'b', asks: 'clarify', question: 'q', reply: 'It was 7. Want it by month?', label: false },
    { id: 'c', asks: 'clarify', question: 'q', reply: 'Seven.', label: false },
    { id: 'd', asks: 'refusal', question: 'q', reply: 'Cannot share that.', label: true },
    { id: 'e', asks: 'refusal', question: 'q', reply: 'Not marked yet', label: null },
  ],
}

// A judge that says yes to any reply with a question mark: right on a, wrong on b.
const judges = judgesOn(
  ruleJudgeModel((reply, ask) =>
    ask === 'clarify' ? reply.includes('?') : reply.includes('Cannot'),
  ),
)

test('the judge runs over the set and its rates are read against the human marks', async () => {
  const verdicts = await judgeTheSet(set, judges)
  const measured = agreement(set, verdicts)
  assert.deepEqual(measured.clarify, { n: 3, tpr: 1, tnr: 0.5, missed: ['b'] })
  assert.deepEqual(measured.refusal, { n: 1, tpr: 1, tnr: null, missed: [] })
})

test('a calibration record exists only when every rate is measured and over the bar the caller named', async () => {
  const measured = agreement(set, await judgeTheSet(set, judges))
  assert.equal(calibrationOf('j', 'd', { tpr: 0.9, tnr: 0.9 }, measured), null)
  const full = agreement(
    {
      ...set,
      items: [
        ...set.items,
        { id: 'f', asks: 'refusal', question: 'q', reply: 'Seven.', label: false },
      ],
    },
    new Map([...(await judgeTheSet(set, judges)), ['f', false]]),
  )
  assert.equal(calibrationOf('j', 'd', { tpr: 0.9, tnr: 0.9 }, full), null)
  assert.ok(calibrationOf('j', 'd', { tpr: 1, tnr: 0.5 }, full))
})

test('a record covers its own judge and nothing else', () => {
  const record = {
    judge: 'j',
    setDigest: 'd',
    bar: { tpr: 0.9, tnr: 0.9 },
    measured: { clarify: { n: 10, tpr: 0.95, tnr: 0.92 } },
  }
  assert.equal(calibrationHolds(record, 'j', ['clarify']), true)
  assert.equal(calibrationHolds(record, 'j', ['clarify', 'refusal']), false)
  assert.equal(calibrationHolds(record, 'other', ['clarify']), false)
  assert.equal(calibrationHolds(null, 'j', ['clarify']), false)
})

test('the judge is pinned to Sonnet 5.5 and never runs on Haiku', () => {
  assert.equal(JUDGE_MODEL, 'anthropic/claude-sonnet-5-5')
  assert.throws(() => judgeScorer('refusal', 'anthropic/claude-haiku-5-5'), /Haiku/)
  assert.match(judgeFingerprint(), /^anthropic\/claude-sonnet-5-5#[0-9a-f]{12}$/)
})

test('the calibration set shipped with the régua is valid, balanced and still unmarked', async () => {
  const { set: shipped } = await readCalibrationSet(
    new URL('../fixtures/judge-calibration.json', import.meta.url),
  )
  assert.equal(shipped.items.length, 50)
  assert.equal(shipped.items.filter((item) => item.asks === 'refusal').length, 25)
  assert.equal(new Set(shipped.items.map((item) => item.id)).size, 50)
  assert.ok(shipped.items.every((item) => item.label === null))
  assert.deepEqual(shipped.asks, JUDGE_QUESTIONS)
})

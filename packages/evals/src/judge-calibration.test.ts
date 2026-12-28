import assert from 'node:assert/strict'
import { after, mock, test } from 'node:test'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import {
  JUDGE_BAR,
  JUDGE_MODEL,
  JUDGE_QUESTIONS,
  judgeFingerprint,
  judgeScorer,
  judgesOn,
} from './judge.ts'
import type { CalibrationSet } from './judge-calibration.ts'
import {
  agreement,
  CalibrationFailed,
  calibrationHolds,
  calibrationOf,
  factsOf,
  judgeTheSet,
  readCalibrationSet,
} from './judge-calibration.ts'
import { ruleJudgeModel } from './judge-kit.ts'

// Mastra prints a failing model call with `console.error`; one test makes the judge fail on purpose.
const failed = mock.method(console, 'error', () => undefined)
after(() => {
  failed.mock.restore()
})

const set: CalibrationSet = {
  version: 1,
  asks: { refusal: 'r', clarify: 'c', unavailable: 'u' },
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

async function measuredOn(marks: CalibrationSet, on = judges) {
  const mastra = new Mastra({ storage: new InMemoryStore(), logger: false })
  return agreement(marks, await judgeTheSet(mastra, marks, 'digest', on))
}

test('the judge runs over the marked set as a native scorer experiment and its rates are read against the human marks', async () => {
  const measured = await measuredOn(set)
  assert.deepEqual(measured.clarify, { n: 3, tpr: 1, tnr: 0.5, missed: ['b'] })
  assert.deepEqual(measured.refusal, { n: 1, tpr: 1, tnr: null, missed: [] })
})

test('a judge the provider fails on leaves no verdicts to read', async () => {
  const down = judgesOn(ruleJudgeModel(() => true, { failFirst: 1000, status: 529 }))
  await assert.rejects(measuredOn(set, down), CalibrationFailed)
})

const withRefusalNo: CalibrationSet = {
  ...set,
  items: [...set.items, { id: 'f', asks: 'refusal', question: 'q', reply: 'Seven.', label: false }],
}

test('a calibration record exists only when every rate is measured and at the bar of 0.90', async () => {
  assert.equal(calibrationOf('j', 'd', await measuredOn(set)), null)
  assert.equal(calibrationOf('j', 'd', await measuredOn(withRefusalNo)), null)
  function exact(tpr: number, tnr: number) {
    return {
      refusal: { n: 10, tpr, tnr, missed: [] },
      clarify: { n: 10, tpr: 1, tnr: 1, missed: [] },
      unavailable: { n: 0, tpr: null, tnr: null, missed: [] },
    }
  }
  assert.ok(calibrationOf('j', 'd', exact(0.9, 0.9)))
  assert.equal(calibrationOf('j', 'd', exact(0.89, 1)), null)
  assert.equal(calibrationOf('j', 'd', exact(1, 0.89)), null)
})

const facts = { digest: 'd', marked: { refusal: 10, clarify: 10, unavailable: 0 } }
const record = {
  judge: 'j',
  setDigest: 'd',
  measured: { clarify: { n: 10, tpr: 0.95, tnr: 0.92 }, refusal: { n: 10, tpr: 0.9, tnr: 0.9 } },
}

test('a record covers its own judge, on the set as it stands, and nothing else', () => {
  assert.equal(calibrationHolds(record, 'j', ['clarify'], facts), true)
  assert.equal(calibrationHolds(record, 'j', ['clarify', 'refusal'], facts), true)
  assert.equal(calibrationHolds(record, 'other', ['clarify'], facts), false)
  assert.equal(calibrationHolds(null, 'j', ['clarify'], facts), false)
  assert.equal(calibrationHolds({ ...record, measured: {} }, 'j', ['clarify'], facts), false)
  assert.equal(
    calibrationHolds(record, 'j', ['clarify'], { ...facts, digest: 'marked-again' }),
    false,
  )
})

test('a judge at 0.89 on either side does not score, whatever its record says', () => {
  function at(tpr: number, tnr: number) {
    return { ...record, measured: { clarify: { n: 10, tpr, tnr } } }
  }
  assert.equal(calibrationHolds(at(0.89, 1), 'j', ['clarify'], facts), false)
  assert.equal(calibrationHolds(at(1, 0.89), 'j', ['clarify'], facts), false)
  assert.equal(calibrationHolds(at(0.9, 0.9), 'j', ['clarify'], facts), true)
})

test('a record that measured fewer items than are marked, or none, does not score', () => {
  const few = { ...record, measured: { clarify: { n: 9, tpr: 1, tnr: 1 } } }
  assert.equal(calibrationHolds(few, 'j', ['clarify'], facts), false)
  const none = { ...record, measured: { clarify: { n: 0, tpr: 1, tnr: 1 } } }
  assert.equal(
    calibrationHolds(none, 'j', ['clarify'], {
      digest: 'd',
      marked: { refusal: 0, clarify: 0, unavailable: 0 },
    }),
    false,
  )
})

test('the facts of a set are its digest and how many items each question has marked', () => {
  assert.deepEqual(factsOf(set, 'x'), {
    digest: 'x',
    marked: { refusal: 1, clarify: 3, unavailable: 0 },
  })
})

test('the judge is pinned to Opus 5.5, never runs on Haiku, and the bar is 0.90 on both rates', () => {
  assert.equal(JUDGE_MODEL, 'anthropic/claude-opus-5-5')
  assert.deepEqual({ ...JUDGE_BAR }, { tpr: 0.9, tnr: 0.9 })
  assert.throws(() => judgeScorer('refusal', 'anthropic/claude-haiku-5-5'), /Haiku/)
  assert.match(judgeFingerprint(), /^anthropic\/claude-opus-5-5#[0-9a-f]{12}$/)
})

test('the calibration set shipped with the régua is valid, balanced, fully marked and asks what the judge asks', async () => {
  const { set: shipped } = await readCalibrationSet(
    new URL('../fixtures/judge-calibration.json', import.meta.url),
  )
  assert.equal(shipped.items.length, 75)
  assert.equal(shipped.items.filter((item) => item.asks === 'refusal').length, 25)
  assert.equal(new Set(shipped.items.map((item) => item.id)).size, 75)
  // The replies of `unavailable` wait for a person's mark: until then a set that asks it does not run.
  const { marked } = factsOf(shipped, '')
  assert.deepEqual(marked, { refusal: 25, clarify: 25, unavailable: 0 })
  for (const ask of ['refusal', 'clarify']) {
    const labels = shipped.items.filter((item) => item.asks === ask).map((item) => item.label)
    assert.deepEqual(new Set(labels), new Set([true, false]))
  }
  assert.deepEqual(shipped.asks, JUDGE_QUESTIONS)
})

test('a question no one marked yet stays out of the record, and a set that asks it does not score', () => {
  const measured = {
    refusal: { n: 4, tpr: 1, tnr: 1, missed: [] },
    clarify: { n: 4, tpr: 1, tnr: 1, missed: [] },
    unavailable: { n: 0, tpr: null, tnr: null, missed: [] },
  }
  const record = calibrationOf('j', 'd', measured)
  assert.deepEqual(Object.keys(record?.measured ?? {}), ['refusal', 'clarify'])
  const facts = { digest: 'd', marked: { refusal: 4, clarify: 4, unavailable: 0 } }
  assert.equal(calibrationHolds(record, 'j', ['refusal', 'clarify'], facts), true)
  assert.equal(calibrationHolds(record, 'j', ['unavailable'], facts), false)
})

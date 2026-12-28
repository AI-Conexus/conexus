import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { VariantMarks } from './stats.ts'
import { mcnemarExact, nativeAverage, pairedDifference, passK, tally, wilson95 } from './stats.ts'

function variant(entries: [string, string, (0 | 1)[]][]): VariantMarks {
  return new Map(entries.map(([id, cluster, marks]) => [id, { cluster, marks }]))
}

function near(got: number, want: number, slack = 0.0006): void {
  assert.ok(Math.abs(got - want) <= slack, `${got} is not within ${slack} of ${want}`)
}

/** A variant of `length` questions q0, q1, ..., each with one attempt, its template and its mark given by position. */
function variantOver(length: number, cluster: (i: number) => string, right: (i: number) => 0 | 1) {
  return variant(Array.from({ length }, (_, i) => [`q${i}`, cluster(i), [right(i)]]))
}

test('Wilson interval matches the table of the skill', () => {
  for (const [k, n, low, high] of [
    [12, 24, 0.31, 0.69],
    [80, 104, 0.68, 0.84],
    [400, 520, 0.73, 0.8],
  ] as const) {
    const interval = wilson95(k, n)
    near(interval.low, low, 0.006)
    near(interval.high, high, 0.006)
  }
  assert.deepEqual(wilson95(0, 0), { low: 0, high: 1 })
})

test('exact McNemar matches the values of the skill', () => {
  near(mcnemarExact(4, 0), 0.125, 1e-9)
  near(mcnemarExact(6, 2), 0.289, 0.001)
  near(mcnemarExact(6, 0), 0.03125, 1e-9)
  near(mcnemarExact(5, 0), 0.0625, 1e-9)
  assert.equal(mcnemarExact(0, 0), 1)
  assert.equal(mcnemarExact(3, 3), 1)
})

// The prototype of the study: 7 questions, the baseline right on 4, the variant right on all 7.
const prototypeBaseline = variant([
  ['q1', 'a', [1]],
  ['q2', 'a', [1]],
  ['q3', 'b', [1]],
  ['q4', 'b', [1]],
  ['q5', 'c', [0]],
  ['q6', 'c', [0]],
  ['q7', 'd', [0]],
])
const prototypeVariant = variant([
  ['q1', 'a', [1]],
  ['q2', 'a', [1]],
  ['q3', 'b', [1]],
  ['q4', 'b', [1]],
  ['q5', 'c', [1]],
  ['q6', 'c', [1]],
  ['q7', 'd', [1]],
])

test('the paired difference reproduces the numbers of the prototype', () => {
  function alone(marks: VariantMarks): VariantMarks {
    return new Map([...marks].map(([id, entry]) => [id, { ...entry, cluster: id }]))
  }
  const result = pairedDifference(alone(prototypeVariant), alone(prototypeBaseline))
  assert.equal(result.pairs, 7)
  near(result.meanDiff, 0.429, 0.001)
  near(result.se, 0.202, 0.001)
  near(result.ci95.low, 0.033, 0.001)
  near(result.ci95.high, 0.825, 0.001)
  assert.deepEqual(result.mcnemar, { onlyArm: 3, onlyBaseline: 0, p: 0.25 })
  // The prototype read this as distinguished from the interval alone; at 7 pairs the exact test (p = 0.25) decides.
  assert.equal(result.verdict, 'not_distinguished')
})

test('the interval stays inside the range of a difference', () => {
  const wins = variantOver(
    12,
    (i) => `t${i}`,
    (i) => (i < 11 ? 1 : 0),
  )
  const loses = variantOver(
    12,
    (i) => `t${i}`,
    () => 0,
  )
  const result = pairedDifference(wins, loses)
  assert.equal(result.ci95.high, 1)
  assert.ok(result.ci95.low > 0)
})

test('only the pairs both arms answered count', () => {
  const lost = new Map(prototypeVariant)
  lost.delete('q7')
  const result = pairedDifference(lost, prototypeBaseline)
  assert.equal(result.pairs, 6)
  near(result.meanDiff, 2 / 6, 1e-9)
})

test('an interval that crosses zero is not distinguished', () => {
  const a = variant([
    ['q1', 'a', [1]],
    ['q2', 'b', [0]],
    ['q3', 'c', [1]],
    ['q4', 'd', [0]],
  ])
  const b = variant([
    ['q1', 'a', [0]],
    ['q2', 'b', [1]],
    ['q3', 'c', [1]],
    ['q4', 'd', [0]],
  ])
  const result = pairedDifference(a, b)
  assert.equal(result.verdict, 'not_distinguished')
  assert.equal(result.mcnemar.p, 1)
})

test('questions of one template are not counted as independent', () => {
  // Four templates of two questions each; the two questions of a template always fail or pass together.
  function template(i: number): string {
    return `t${Math.floor(i / 2)}`
  }
  function own(i: number): string {
    return `q${i}`
  }
  const together = pairedDifference(
    variantOver(8, template, (i) => (i < 4 ? 1 : 0)),
    variantOver(8, template, () => 0),
  )
  const apart = pairedDifference(
    variantOver(8, own, (i) => (i < 4 ? 1 : 0)),
    variantOver(8, own, () => 0),
  )
  assert.equal(together.se, apart.se)
  assert.ok(together.seClustered > apart.seClustered)
  assert.ok(together.ci95.high - together.ci95.low > apart.ci95.high - apart.ci95.low)
})

test('pass^k counts the questions right on every attempt', () => {
  const repeated = variant([
    ['q1', 'a', [1, 1, 1]],
    ['q2', 'a', [1, 0, 1]],
    ['q3', 'b', [0, 0, 0]],
    ['q4', 'b', [1, 1]],
  ])
  assert.deepEqual(passK(repeated, 3), { k: 3, allCorrect: 1, of: 3 })
  assert.equal(passK(repeated, 1), null)
})

test('the native average is unpaired and the tally counts a question once', () => {
  const repeated = variant([
    ['q1', 'a', [1, 0]],
    ['q2', 'a', [1]],
  ])
  near(nativeAverage(repeated) ?? -1, 2 / 3, 1e-9)
  assert.deepEqual(tally(repeated), { answered: 2, correct: 2 })
  assert.equal(nativeAverage(new Map()), null)
})

test('a difference of one pair, or of four wins to none in 24 questions, is not distinguished', () => {
  const one = pairedDifference(variant([['q1', 'a', [1]]]), variant([['q1', 'a', [0]]]))
  assert.equal(one.verdict, 'not_distinguished')
  const four = pairedDifference(
    variantOver(
      24,
      (i) => `t${i}`,
      (i) => (i < 4 ? 1 : 0),
    ),
    variantOver(
      24,
      (i) => `t${i}`,
      () => 0,
    ),
  )
  near(four.meanDiff, 4 / 24, 1e-9)
  assert.ok(four.ci95.low > 0, 'the interval alone would call it')
  assert.equal(four.mcnemar.p, 0.125)
  assert.equal(four.verdict, 'not_distinguished')
})

function wins(won: number, lost: number) {
  return pairedDifference(
    variantOver(
      20,
      (i) => `t${i}`,
      (i) => (i < won ? 1 : 0),
    ),
    variantOver(
      20,
      (i) => `t${i}`,
      (i) => (i >= won && i < won + lost ? 1 : 0),
    ),
  )
}

test('a non-zero mean whose test does not reach 5% is not distinguished, and one that does is', () => {
  const six = wins(6, 2)
  assert.ok(six.meanDiff > 0)
  assert.equal(six.verdict, 'not_distinguished')
  assert.equal(wins(10, 0).verdict, 'distinguished')
})

test('a mean that leans one way while the first attempts lean the other is not distinguished', () => {
  // Ten questions, three attempts: the variant wins the first attempt of 8 questions and loses the other two attempts,
  // the baseline wins every later attempt; the mean favours the baseline, McNemar on first attempts favours the variant.
  const rows = Array.from({ length: 10 }, (_, i): [string, string, (0 | 1)[]] => [
    `q${i}`,
    `t${i}`,
    i < 8 ? [1, 0, 0] : [0, 0, 0],
  ])
  const against = Array.from({ length: 10 }, (_, i): [string, string, (0 | 1)[]] => [
    `q${i}`,
    `t${i}`,
    i < 8 ? [0, 1, 1] : [0, 0, 0],
  ])
  const result = pairedDifference(variant(rows), variant(against))
  assert.ok(result.meanDiff < 0)
  assert.ok(result.mcnemar.onlyArm > result.mcnemar.onlyBaseline)
  assert.equal(result.verdict, 'not_distinguished')
})

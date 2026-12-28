/**
 * The statistics of a comparison. Mastra's `compareExperiments` gives each side's own average and a delta; it has no
 * interval, no paired test and no pass^k, and a `notScorable` item drops out of one side only (card #1724,
 * boundaries "The paired statistics are ours"). Everything here is pure arithmetic over right/wrong marks.
 *
 * Sources: Miller, "Adding Error Bars to Evals" (arXiv 2411.00640): paired differences and clustered errors.
 * Yao et al., tau-bench (arXiv 2406.12045): pass^k.
 */

export type Interval = { low: number; high: number }

/** What one variant did on one question: the marks of the attempts that were answered (1 right, 0 wrong). */
export type ItemMarks = { cluster: string; marks: (0 | 1)[] }

/** One variant's answered attempts by question id. A question with no answered attempt is not in the map. */
export type VariantMarks = ReadonlyMap<string, ItemMarks>

const Z95 = 1.959964

/** The Wilson score interval for k right out of n. With no question it says nothing, so it spans 0 to 1. */
export function wilson95(k: number, n: number): Interval {
  if (n === 0) return { low: 0, high: 1 }
  const p = k / n
  const z2 = Z95 * Z95
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n)
  const half = (Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n)
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) }
}

/** The exact McNemar test: a two-sided binomial test of b against b + c at one half. */
export function mcnemarExact(onlyArm: number, onlyBaseline: number): number {
  const n = onlyArm + onlyBaseline
  if (n === 0) return 1
  const smaller = Math.min(onlyArm, onlyBaseline)
  let tail = 0
  for (let i = 0; i <= smaller; i += 1) tail += binomial(n, i)
  return Math.min(1, 2 * tail * 0.5 ** n)
}

function binomial(n: number, k: number): number {
  let result = 1
  for (let i = 1; i <= k; i += 1) result = (result * (n - k + i)) / i
  return result
}

type McNemar = { onlyArm: number; onlyBaseline: number; p: number }

export type PairStats = {
  pairs: number
  meanDiff: number
  se: number
  seClustered: number
  ci95: Interval
  mcnemar: McNemar
  verdict: 'distinguished' | 'not_distinguished'
}

function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

/**
 * The variant against its baseline over the questions both answered, and only those: a question one variant lost to a
 * provider error is in neither average. The mark of a question is the mean of its answered attempts; the
 * McNemar test counts the first answered attempt of each variant, so repeating does not inflate it.
 *
 * The interval uses the larger of the plain and the clustered standard error, so questions filled from one
 * template never count as more independent than they are. With each question its own cluster the two are equal.
 * The interval is cut at the difference's own range, -1 to 1. The verdict is `distinguished` only when the exact
 * McNemar test is below 5% and, from 50 pairs up, the interval also leaves zero.
 */
export function pairedDifference(variant: VariantMarks, baseline: VariantMarks): PairStats {
  const diffs: number[] = []
  const clusters: string[] = []
  let onlyArm = 0
  let onlyBaseline = 0
  for (const [id, own] of variant) {
    const base = baseline.get(id)
    if (!base || own.marks.length === 0 || base.marks.length === 0) continue
    diffs.push(mean(own.marks) - mean(base.marks))
    clusters.push(own.cluster)
    const first = own.marks[0]
    const baseFirst = base.marks[0]
    if (first === 1 && baseFirst === 0) onlyArm += 1
    if (first === 0 && baseFirst === 1) onlyBaseline += 1
  }
  const pairs = diffs.length
  const mcnemar = { onlyArm, onlyBaseline, p: mcnemarExact(onlyArm, onlyBaseline) }
  if (pairs === 0) {
    return {
      pairs,
      meanDiff: 0,
      se: 0,
      seClustered: 0,
      ci95: { low: 0, high: 0 },
      mcnemar,
      verdict: 'not_distinguished',
    }
  }
  const meanDiff = mean(diffs)
  const residuals = diffs.map((d) => d - meanDiff)
  const se = pairs > 1 ? Math.sqrt(sumSquares(residuals) / (pairs * (pairs - 1))) : 0
  const seClustered = clusteredSe(residuals, clusters, se)
  const reach = Z95 * Math.max(se, seClustered)
  const ci95 = { low: Math.max(-1, meanDiff - reach), high: Math.min(1, meanDiff + reach) }
  return {
    pairs,
    meanDiff,
    se,
    seClustered,
    ci95,
    mcnemar,
    verdict: distinguished(pairs, ci95, mcnemar.p, meanDiff, mcnemar)
      ? 'distinguished'
      : 'not_distinguished',
  }
}

/** Below this many pairs the normal interval is not trusted and the exact test decides alone (skill rounds.md). */
const EXACT_BELOW = 50

function distinguished(
  pairs: number,
  ci95: Interval,
  p: number,
  meanDiff: number,
  mcnemar: McNemar,
): boolean {
  if (p >= 0.05) return false
  // With repeats the mean can lean one way and the first attempts the other; then nothing is distinguished.
  if (Math.sign(meanDiff) !== Math.sign(mcnemar.onlyArm - mcnemar.onlyBaseline)) return false
  return pairs < EXACT_BELOW || ci95.low > 0 || ci95.high < 0
}

function sumSquares(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value * value, 0)
}

/** The plain variance plus the covariance of questions in the same cluster (Miller 2024, section 2.2, equation 4). */
function clusteredSe(
  residuals: readonly number[],
  clusters: readonly string[],
  plain: number,
): number {
  const n = residuals.length
  const sums = new Map<string, { total: number; squares: number }>()
  residuals.forEach((residual, i) => {
    const key = clusters[i] ?? ''
    const held = sums.get(key) ?? { total: 0, squares: 0 }
    held.total += residual
    held.squares += residual * residual
    sums.set(key, held)
  })
  let cross = 0
  for (const { total, squares } of sums.values()) cross += total * total - squares
  const variance = plain * plain + cross / (n * n)
  return Math.sqrt(Math.max(variance, 0))
}

/** The questions right in every one of k attempts, among those with k answered attempts. */
export function passK(
  variant: VariantMarks,
  k: number,
): { k: number; allCorrect: number; of: number } | null {
  if (k < 2) return null
  let of = 0
  let allCorrect = 0
  for (const { marks } of variant.values()) {
    if (marks.length < k) continue
    of += 1
    if (marks.slice(0, k).every((mark) => mark === 1)) allCorrect += 1
  }
  return { k, allCorrect, of }
}

/** Right and answered attempts of one variant, counted per question (a question counts once, as its first attempt). */
export function tally(variant: VariantMarks): { answered: number; correct: number } {
  let correct = 0
  for (const { marks } of variant.values()) if (marks[0] === 1) correct += 1
  return { answered: variant.size, correct }
}

/** The native `avgScore` of Mastra for one variant: the mean of every stored mark, unpaired. */
export function nativeAverage(variant: VariantMarks): number | null {
  const all = [...variant.values()].flatMap((entry) => entry.marks)
  return all.length === 0 ? null : mean(all)
}

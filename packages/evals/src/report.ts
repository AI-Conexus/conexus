import type { ComparisonReport, PairReport, VariantReport } from './driver.ts'

function points(value: number): string {
  return `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}`
}

function usd(value: number | null): string {
  return value === null ? 'n/a' : `$${value.toFixed(2)}`
}

function p(value: number): string {
  return value < 0.001 ? '< 0.001' : value.toFixed(3)
}

function variantLine(variant: VariantReport): string {
  const codes = Object.entries(variant.providerErrorCodes)
    .map(([code, count]) => `${code}=${count}`)
    .join(' ')
  return [
    `${variant.arm}: ${variant.correct} of ${variant.answered} right, ${variant.answered - variant.correct - variant.notAttempted} wrong, ${variant.notAttempted} not attempted`,
    `(Wilson ${(variant.wilson95.low * 100).toFixed(1)} to ${(variant.wilson95.high * 100).toFixed(1)} %)`,
    `${variant.providerErrors} provider errors apart${codes ? ` (${codes})` : ''}`,
    `${variant.harnessErrors} harness errors apart`,
    variant.passK
      ? `pass^${variant.passK.k} ${variant.passK.allCorrect} of ${variant.passK.of}`
      : null,
    `cost ${usd(variant.costUsd)}${variant.costPerCorrectUsd === null ? '' : ` (${usd(variant.costPerCorrectUsd)} per right answer)`}`,
  ]
    .filter(Boolean)
    .join(', ')
}

/** The sentence the founder reads: the pair, the interval, the test, and what stayed apart. */
export function pairLine(pair: PairReport): string {
  const head = `${pair.arm} against ${pair.baseline} on ${pair.pairs} questions both answered:`
  const span = `interval ${points(pair.ci95.low)} to ${points(pair.ci95.high)}, McNemar p ${p(pair.mcnemar.p)}`
  if (pair.verdict === 'not_distinguished') {
    return `${head} not distinguished (${points(pair.meanDiff)} points, ${span})`
  }
  return `${head} ${points(pair.meanDiff)} points, ${span} (${pair.mcnemar.onlyArm} only ${pair.arm}, ${pair.mcnemar.onlyBaseline} only ${pair.baseline})`
}

export function formatReport(report: ComparisonReport): string[] {
  const lines = [
    'The arms are laboratory agents with the Hub lake tools: the round measures the idea, not the product agent.',
  ]
  lines.push(...report.arms.map(variantLine))
  if (report.kind === 'invalid') {
    lines.push(`${report.reason}: no comparison is given`)
    return lines
  }
  lines.push(...report.pairs.map(pairLine))
  for (const [name, groups] of [
    ['band', report.byBand],
    ['domain', report.byDomain],
  ] as const) {
    for (const [key, pairs] of Object.entries(groups)) {
      lines.push(...pairs.map((pair) => `  ${name} ${key}: ${pairLine(pair)}`))
    }
  }
  if (report.heldOut.some((pair) => pair.pairs > 0)) {
    lines.push(...report.heldOut.map((pair) => `held out: ${pairLine(pair)}`))
  }
  lines.push(
    ...report.byTrap.map((trap) => `trap ${trap.trapId}: ${trap.count} (${trap.description})`),
  )
  lines.push(...report.warnings)
  return lines
}

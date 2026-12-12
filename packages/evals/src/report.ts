import type { ArmReport, PairReport, RoundReport } from './driver.ts'

function points(value: number): string {
  return `${value >= 0 ? '+' : ''}${(value * 100).toFixed(1)}`
}

function usd(value: number | null): string {
  return value === null ? 'n/a' : `$${value.toFixed(2)}`
}

function p(value: number): string {
  return value < 0.001 ? '< 0.001' : value.toFixed(3)
}

function armLine(arm: ArmReport): string {
  const codes = Object.entries(arm.providerErrorCodes)
    .map(([code, count]) => `${code}=${count}`)
    .join(' ')
  return [
    `${arm.arm}: ${arm.correct} of ${arm.answered} right, ${arm.answered - arm.correct - arm.notAttempted} wrong, ${arm.notAttempted} not attempted`,
    `(Wilson ${(arm.wilson95.low * 100).toFixed(1)} to ${(arm.wilson95.high * 100).toFixed(1)} %)`,
    `${arm.providerErrors} provider errors apart${codes ? ` (${codes})` : ''}`,
    `${arm.harnessErrors} harness errors apart`,
    arm.passK ? `pass^${arm.passK.k} ${arm.passK.allCorrect} of ${arm.passK.of}` : null,
    `cost ${usd(arm.costUsd)}${arm.costPerCorrectUsd === null ? '' : ` (${usd(arm.costPerCorrectUsd)} per right answer)`}`,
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

export function formatReport(report: RoundReport): string[] {
  const lines = [
    'The arms are laboratory agents with the Hub lake tools: the round measures the idea, not the product agent.',
  ]
  lines.push(...report.arms.map(armLine))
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

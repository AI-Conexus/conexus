import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { Mastra } from '@mastra/core/mastra'
import { JUDGE_BAR, judgeFingerprint, judgesOn } from './judge.ts'
import { agreement, calibrationOf, judgeTheSet, readCalibrationSet } from './judge-calibration.ts'

/** The one paid step of a calibration: the judge answers every marked reply, as a native Mastra experiment. */
const { values } = parseArgs({ options: { arms: { type: 'string' }, out: { type: 'string' } } })
if (!values.arms || !values.out) {
  console.error(
    'usage: pnpm --filter @conexus/evals judge:calibrate --arms <module with default(): {mastra}> --out <dataset folder>/judge-calibration.receipt.json',
  )
  process.exit(2)
}
const lab: unknown = await import(pathToFileURL(resolve(values.arms)).href)
const build = typeof lab === 'object' && lab !== null && 'default' in lab ? lab.default : null
if (typeof build !== 'function') throw new Error(`${values.arms} has no default export`)
const { mastra }: { mastra: Mastra } = await build()
const { set, digest } = await readCalibrationSet(
  new URL('../fixtures/judge-calibration.json', import.meta.url),
)
const verdicts = await judgeTheSet(mastra, set, digest, judgesOn())
const measured = agreement(set, verdicts)
console.log(JSON.stringify(measured))
const record = calibrationOf(judgeFingerprint(), digest, measured)
if (!record) {
  console.error(
    `JUDGE_BELOW_BAR tpr>=${JUDGE_BAR.tpr} and tnr>=${JUDGE_BAR.tnr} on every question, each with marked items; nothing written`,
  )
  process.exit(1)
}
await writeFile(values.out, `${JSON.stringify(record, null, 2)}\n`)
console.log(`JUDGE_CALIBRATED ${record.judge}`)

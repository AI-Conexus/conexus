import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { JUDGE_BAR } from './judge.ts'
import type { CalibrationArms } from './judge-calibration.ts'
import { calibrate, readCalibrationSet } from './judge-calibration.ts'

/** The one paid step of a calibration: the judge answers every marked reply, as a native Mastra experiment. */
const { values } = parseArgs({
  options: { arms: { type: 'string' }, ceiling: { type: 'string' }, out: { type: 'string' } },
})
const ceilingUsd = Number(values.ceiling)
if (!values.arms || !values.out || !(ceilingUsd > 0)) {
  console.error(
    'usage: pnpm --filter @conexus/evals judge:calibrate --arms <module> --ceiling <usd> --out <dataset folder>/judge-calibration.record.json',
  )
  process.exit(2)
}
const lab: unknown = await import(pathToFileURL(resolve(values.arms)).href)
const build =
  typeof lab === 'object' && lab !== null && 'calibrationArms' in lab ? lab.calibrationArms : null
if (typeof build !== 'function') throw new Error(`${values.arms} has no calibrationArms export`)
const marks = await readCalibrationSet(
  new URL('../fixtures/judge-calibration.json', import.meta.url),
)
const arms: CalibrationArms = await build()
try {
  const record = await calibrate({ ...arms, ...marks, ceilingUsd, log: console.log })
  if (!record) {
    console.error(
      `JUDGE_BELOW_BAR tpr>=${JUDGE_BAR.tpr} and tnr>=${JUDGE_BAR.tnr} on every question, each with marked items; nothing written`,
    )
    process.exitCode = 1
  } else {
    const text = `${JSON.stringify(record, null, 2)}\n`
    await writeFile(values.out, text)
    console.log(`${text}JUDGE_CALIBRATED ${record.judge}`)
  }
} finally {
  await arms.close?.()
}

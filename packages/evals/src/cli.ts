import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { Mastra } from '@mastra/core/mastra'
import { z } from 'zod'
import { readDatasetFile, syncDataset } from './dataset.ts'
import { ComparisonRefused, compareVariants } from './driver.ts'
import { GoldCheckReceipt } from './gold-check.ts'
import { factsOf, JudgeCalibration, readCalibrationSet } from './judge-calibration.ts'
import { formatReport } from './report.ts'
import type { Target, VariantId } from './targets.ts'

/** What a lab's variants module gives the comparison: the Mastra it stores in, the variants, and the baseline among them. */
export type VariantsModule = {
  default: () => Promise<{ mastra: Mastra; arms: Target[]; baseline: VariantId }>
}

function isVariantsModule(value: unknown): value is VariantsModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    'default' in value &&
    typeof value.default === 'function'
  )
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    arms: { type: 'string' },
    set: { type: 'string' },
    attempts: { type: 'string', default: '1' },
    ceiling: { type: 'string' },
    'per-question': { type: 'string' },
    'per-judge': { type: 'string' },
    commit: { type: 'string' },
    out: { type: 'string' },
  },
})
const Numbers = z.object({
  attempts: z.coerce.number().int().min(1),
  ceiling: z.coerce.number().finite().positive(),
  perQuestion: z.coerce.number().finite().positive(),
})
const [path] = positionals
if (
  !path ||
  !values.arms ||
  !values.set ||
  !values.ceiling ||
  !values['per-question'] ||
  !values.commit
) {
  console.error(
    'usage: pnpm --filter @conexus/evals round <dataset.json> --arms <module> --set <name> --ceiling <usd> --per-question <usd> [--per-judge <usd>, needed when the set has refusals or questions back] --commit <sha> [--attempts 1] [--out report.json]',
  )
  process.exit(2)
}

const numbers = Numbers.safeParse({
  attempts: values.attempts,
  ceiling: values.ceiling,
  perQuestion: values['per-question'],
})
if (!numbers.success) {
  console.error(
    `--attempts, --ceiling and --per-question must be plain numbers (dollars, no unit or comma): ${numbers.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
  )
  process.exit(2)
}

const { file, digest } = await readDatasetFile(path)
const folder = dirname(path)
const receipts = await Promise.all(
  (await readdir(folder))
    .filter((name) => /^gold-check\..+\.json$/.test(name))
    .map(async (name) =>
      GoldCheckReceipt.parse(JSON.parse(await readFile(join(folder, name), 'utf8'))),
    ),
)
const calibrationFile = join(folder, 'judge-calibration.receipt.json')
const judgeCalibration = (await readdir(folder)).includes('judge-calibration.receipt.json')
  ? JudgeCalibration.parse(JSON.parse(await readFile(calibrationFile, 'utf8')))
  : null
const { set: marks, digest: marksDigest } = await readCalibrationSet(
  new URL('../fixtures/judge-calibration.json', import.meta.url),
)
const lab: unknown = await import(pathToFileURL(resolve(values.arms)).href)
if (!isVariantsModule(lab))
  throw new Error(`${values.arms} has no default export that builds the arms`)
const { mastra, arms: variants, baseline } = await lab.default()
const synced = await syncDataset(mastra, file)
console.log(`DATASET_SYNCED v${synced.version} added=${synced.added} unchanged=${synced.unchanged}`)

try {
  const report = await compareVariants({
    mastra,
    dataset: { id: synced.datasetId, version: synced.version, digest, file, receipts },
    variants,
    baseline,
    attempts: numbers.data.attempts,
    ceilingUsd: numbers.data.ceiling,
    perQuestionUsd: numbers.data.perQuestion,
    ...(values['per-judge'] === undefined ? {} : { perJudgeUsd: Number(values['per-judge']) }),
    experimentSetId: values.set,
    judgeCalibration,
    calibrationSet: factsOf(marks, marksDigest),
    provenance: {
      source: 'local',
      sourceId: `${file.name}@${file.version}.seed${file.generator.seed}`,
      sourceVersion: values.commit,
    },
  })
  for (const line of formatReport(report)) console.log(line)
  if (values.out) await writeFile(values.out, `${JSON.stringify(report, null, 2)}\n`)
  process.exit(report.kind === 'valid' ? 0 : 1)
} catch (error) {
  if (error instanceof ComparisonRefused) {
    console.error(`${error.code} ${error.message} experiments=${error.experimentIds.join(',')}`)
    process.exit(1)
  }
  throw error
}

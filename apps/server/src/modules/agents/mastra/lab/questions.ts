import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { LabDatasetId } from '@conexus/contracts'
import type { CalibrationSetFacts } from '@conexus/evals'
import {
  DatasetFile,
  factsOf,
  JudgeCalibration,
  mastraDatasetName,
  readCalibrationSet,
  syncDataset,
} from '@conexus/evals'
import type { Mastra } from '@mastra/core/mastra'

// Resolved by the package's export, so the built image finds them too.
const FIXTURE = new URL(import.meta.resolve('@conexus/evals/fixtures/lab-pt.dataset.json'))
const MARKS = new URL(import.meta.resolve('@conexus/evals/fixtures/judge-calibration.json'))
const RECORD = new URL(import.meta.resolve('@conexus/evals/fixtures/judge-calibration.record.json'))

export type LabQuestions = { id: LabDatasetId; file: DatasetFile; digest: string }

/** The name a person reads for the set, in the screen's two languages. */
const TITLE = { 'pt-BR': 'Compras, vendas e estoque', en: 'Purchases, sales and stock' }

/** The Lab's one set of questions, as the package that owns them generated it. */
export async function labQuestions(): Promise<LabQuestions> {
  const bytes = await readFile(FIXTURE)
  const file = DatasetFile.parse(JSON.parse(bytes.toString('utf8')))
  const digest = createHash('sha256').update(bytes).digest('hex')
  return { id: LabDatasetId.parse(mastraDatasetName(file)), file, digest }
}

/** Puts the questions into the Lab's dataset; the same file again adds nothing. */
export async function seedQuestions(mastra: Mastra) {
  const { file } = await labQuestions()
  return syncDataset(mastra, file, { title: TITLE })
}

export type LabJudgeRecord = { record: JudgeCalibration | null; marks: CalibrationSetFacts }

/** The marks a person made and what the judge measured on them; no record until a calibration wrote one. */
export async function labJudgeRecord(): Promise<LabJudgeRecord> {
  const { set, digest } = await readCalibrationSet(MARKS)
  const record = await readFile(RECORD, 'utf8').then(
    (text) => JudgeCalibration.parse(JSON.parse(text)),
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    },
  )
  return { record, marks: factsOf(set, digest) }
}

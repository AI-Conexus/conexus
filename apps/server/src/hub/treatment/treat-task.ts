import { writeFileSync } from 'node:fs'
import {
  CompanyId,
  LakeTableName,
  NoTemplate,
  TestEnd,
  TREATMENT_TESTS_MAX,
  TreatmentRunId,
  TreatTest,
} from '@conexus/hub-api'
import { z } from 'zod'
import { TAG_COMPANY } from '../../platform/aws-names.ts'
import { AwsRegion } from '../../platform/config-aws.ts'
import { LakeArea } from '../../platform/lake-areas.ts'
import { taskOutcome } from '../../platform/task-outcome.ts'
import { conditionOf } from '../access/public.ts'

export const ModelName = z
  .string()
  .regex(/^(tratado|negocio)__[a-z][a-z0-9_]{0,59}$/)
  .brand('ModelName')
export type ModelName = z.infer<typeof ModelName>

/** The dbt model of a table: the name the task builds and `model_run` records. */
export function modelNameOf(layer: string, table: string) {
  return `${layer}__${table}`
}

/** The shape of a mark: the company's clause first, which `entry.py` and the spec's refinement check. */
const COMPANY_CLAUSE_FIRST = new RegExp(
  `^context\\.iam\\.principalTags\\.hasTag\\("${TAG_COMPANY}"\\) && `,
)

/** A table name written in `sql` that names a model of `after`; `end` is exclusive, in UTF-16 units. */
const Read = z.object({ start: z.int().min(0), end: z.int().min(1), model: ModelName })

export const TreatModel = z
  .object({
    name: ModelName,
    layer: LakeArea.extract(['tratado', 'negocio']),
    table: LakeTableName,
    sql: z.string().max(20_000).regex(NoTemplate),
    after: z.array(ModelName),
    tests: z.array(TreatTest).max(TREATMENT_TESTS_MAX).default([]),
    /** Where the task writes the candidate of a model rebuilt in the same run. */
    reads: z.array(Read).default([]),
    /** The conditions of this table's readers (`conditionOf`), which the task grants again after each swap. */
    marks: z.array(z.string().max(2_000).regex(COMPANY_CLAUSE_FIRST)).max(500).default([]),
  })
  .superRefine(({ sql, after, reads }, context) => {
    const sorted = reads.toSorted((a, b) => a.start - b.start)
    const overlaps = sorted.some((read, at) => at > 0 && read.start < (sorted[at - 1]?.end ?? 0))
    const outside = reads.some((read) => read.start >= read.end || read.end > sql.length)
    if (overlaps || outside || reads.some((read) => !after.includes(read.model)))
      context.addIssue({ code: 'custom', path: ['reads'], message: 'a read is not a name of sql' })
  })
export type TreatModel = z.infer<typeof TreatModel>

export const TreatTaskSpec = z
  .object({
    version: z.literal(1),
    runId: TreatmentRunId,
    attempt: z.int().min(1),
    companyId: CompanyId,
    lake: z.object({ bucketArn: z.string(), region: AwsRegion }),
    resultObject: z.url(),
    models: z.array(TreatModel).min(1).max(200),
    select: z.array(ModelName).min(1),
  })
  .superRefine(({ companyId, models, select }, context) => {
    const names = new Set(models.map((model) => model.name))
    const company = conditionOf(companyId, { kind: 'COMPANY' })
    function refuse(field: 'models' | 'select', message: string) {
      context.addIssue({ code: 'custom', path: [field], message })
    }
    if (names.size < models.length) refuse('models', 'a model name repeats')
    if (models.some((model) => model.after.some((name) => !names.has(name))))
      refuse('models', 'after names a model outside models')
    if (select.some((name) => !names.has(name)))
      refuse('select', 'select names a model outside models')
    function foreign({ marks }: TreatModel) {
      return marks.some((mark) => mark !== company && !mark.startsWith(`${company} && `))
    }
    if (models.some(foreign)) refuse('models', 'a mark is not under the company clause of the run')
  })
export type TreatTaskSpec = z.infer<typeof TreatTaskSpec>

/** A code only: Athena's sentence may carry a cell's value, and the result must not. */
const TreatFailureCode = z.string().regex(/^[A-Z][A-Z_]{2,63}$/)

const ModelEnd = z.discriminatedUnion('status', [
  z.object({
    name: ModelName,
    status: z.literal('BUILT'),
    rows: z.int().min(0),
    tests: z.array(TestEnd),
  }),
  /** A blocking test failed: the published table stays as it was. */
  z.object({ name: ModelName, status: z.literal('HELD'), tests: z.array(TestEnd).min(1) }),
  z.object({
    name: ModelName,
    status: z.literal('FAILED'),
    /** Athena's type, or `TREAT_SWAP_FAILED` when the built table could not take the name. */
    failure: TreatFailureCode,
    /** The line of the person's SQL; null when the error names none inside it. */
    line: z.int().min(1).nullable(),
  }),
  z.object({ name: ModelName, status: z.literal('SKIPPED') }),
])

export const TreatTaskResult = z.object({
  type: z.literal('TREAT_RESULT'),
  version: z.literal(1),
  runId: TreatmentRunId,
  attempt: z.int().min(1),
  outcome: taskOutcome({ code: z.enum(['TREAT_SPEC_INVALID', 'TREAT_ENGINE_FAILED']) }),
  models: z.array(ModelEnd),
})
export type TreatTaskResult = z.infer<typeof TreatTaskResult>

export const TREAT_TASK_SCHEMA = new URL(
  '../../../../extraction/contract/treat-task.schema.json',
  import.meta.url,
)

export function treatTaskSchema() {
  return { spec: z.toJSONSchema(TreatTaskSpec), result: z.toJSONSchema(TreatTaskResult) }
}

if (import.meta.main)
  writeFileSync(TREAT_TASK_SCHEMA, `${JSON.stringify(treatTaskSchema(), null, 2)}\n`)

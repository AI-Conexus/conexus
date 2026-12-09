import { z } from 'zod'
import { LakeTableName } from './lake-copies.ts'

/** A person's SQL that dbt would not read as a template. A regex, so the JSON Schema carries it and the task refuses it too. */
export const NoTemplate = /^(?![\s\S]*\{[{%#])[\s\S]+$/

/** `BLOCK` keeps the published table when the test fails; `WARN` swaps and says so. */
export const TestLevel = z.enum(['BLOCK', 'WARN'])
export type TestLevel = z.infer<typeof TestLevel>
/** Never `__`: a test's node in the dbt project is `<model>__<id>`, so two pairs could name one node (#2007). */
export const TestId = z
  .string()
  .regex(/^(?!.*__)[a-z][a-z0-9_]{0,79}$/)
  .brand('TestId')
export type TestId = z.infer<typeof TestId>
const TestColumn = z.string().regex(/^[a-z][a-z0-9_]{0,59}$/)
/** dbt renders a generic test's arguments as Jinja, and one that reads like `env_var(...)` as a
 * call (`dbt/clients/jinja.py:236-250`, dbt-core 1.12.7): a value is refused both. */
const TestValue = z
  .string()
  .max(100)
  .regex(/^(?![\s\S]*\{[{%#])(?!\s*(?:env_var|ref|var|source|doc)\s*\()[\s\S]*$/)

export const TreatTest = z.discriminatedUnion('kind', [
  z.object({ id: TestId, level: TestLevel, kind: z.literal('NOT_NULL'), column: TestColumn }),
  z.object({
    id: TestId,
    level: TestLevel,
    kind: z.literal('UNIQUE'),
    columns: z.array(TestColumn).min(1).max(8),
  }),
  z.object({
    id: TestId,
    level: TestLevel,
    kind: z.literal('ACCEPTED_VALUES'),
    column: TestColumn,
    values: z.array(TestValue).min(1).max(100),
  }),
  z.object({
    id: TestId,
    level: TestLevel,
    kind: z.literal('RELATIONSHIP'),
    column: TestColumn,
    /** Checked against the published table, with no edge between the two models. */
    to: z.object({
      layer: z.enum(['tratado', 'negocio']),
      table: LakeTableName,
      column: TestColumn,
    }),
  }),
  z.object({
    id: TestId,
    level: TestLevel,
    kind: z.literal('MATCH'),
    measure: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('COUNT') }),
      z.object({ kind: z.literal('SUM'), column: TestColumn }),
    ]),
    /** One SELECT over `current` that returns one number, compared with the measure. */
    control: z.string().max(5_000).regex(NoTemplate),
  }),
])
export type TreatTest = z.infer<typeof TreatTest>

/** A test's state and count only: Athena's sentence and the failing rows stay out (security S41). */
export const TestEnd = z.discriminatedUnion('outcome', [
  z.object({ id: TestId, outcome: z.literal('PASS') }),
  z.object({ id: TestId, outcome: z.literal('FAIL'), failures: z.int().min(1) }),
  z.object({ id: TestId, outcome: z.literal('ERROR') }),
])
export type TestEnd = z.infer<typeof TestEnd>

/** A test of a table and where it comes from, with its last result; null: it has not run. */
export const TestView = z.object({
  test: TreatTest,
  origin: z.enum(['MOLD', 'VERSION']),
  last: TestEnd.nullable(),
})
export type TestView = z.infer<typeof TestView>

/** At most this many tests in one version. */
export const TREATMENT_TESTS_MAX = 30

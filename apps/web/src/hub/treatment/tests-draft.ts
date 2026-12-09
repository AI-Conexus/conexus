import { TestLevel, TREATMENT_TESTS_MAX, TreatTest } from '@conexus/hub-api'
import { z } from 'zod'

const KIND = z.enum(['NOT_NULL', 'UNIQUE', 'ACCEPTED_VALUES', 'RELATIONSHIP', 'MATCH'])
export type TestKind = z.infer<typeof KIND>
export const TEST_KINDS = KIND.options

/**
 * One test as the form holds it: every kind's fields at once, so changing the kind keeps what was
 * typed. `testId` is the test's `id` (react-hook-form's list takes `id` for its own key).
 */
const DraftTest = z.object({
  testId: z.string(),
  level: TestLevel,
  kind: KIND,
  /** The column; for Único, the columns apart by commas; for a sum, the summed column. */
  column: z.string(),
  /** The accepted values, apart by commas. */
  values: z.string(),
  /** The table of a relation, as `layer.table`; empty while none is chosen. */
  target: z.string(),
  targetColumn: z.string(),
  measure: z.enum(['COUNT', 'SUM']),
  control: z.string(),
})
export type DraftTest = z.infer<typeof DraftTest>

function listOf(text: string): string[] {
  return text
    .split(',')
    .map((each) => each.trim())
    .filter(Boolean)
}

function wireOf(draft: DraftTest): z.input<typeof TreatTest> {
  const { testId: id, level, kind } = draft
  const column = draft.column.trim()
  switch (kind) {
    case 'NOT_NULL':
      return { id, level, kind, column }
    case 'UNIQUE':
      return { id, level, kind, columns: listOf(column) }
    case 'ACCEPTED_VALUES':
      return { id, level, kind, column, values: listOf(draft.values) }
    case 'RELATIONSHIP': {
      const [layer, table = ''] = draft.target.split('.')
      const to = {
        layer: layer === 'negocio' ? ('negocio' as const) : ('tratado' as const),
        table,
        column: draft.targetColumn.trim(),
      }
      return { id, level, kind, column, to }
    }
    case 'MATCH': {
      const measure =
        draft.measure === 'SUM' ? { kind: 'SUM' as const, column } : { kind: 'COUNT' as const }
      return { id, level, kind, measure, control: draft.control }
    }
    default:
      return kind satisfies never
  }
}

/** The form's tests, read into the contract's: a draft the contract refuses is an error at its place. */
export const DraftTests = z
  .array(DraftTest.transform(wireOf).pipe(TreatTest))
  .max(TREATMENT_TESTS_MAX)

const BLANK = {
  level: 'BLOCK',
  kind: 'NOT_NULL',
  column: '',
  values: '',
  target: '',
  targetColumn: '',
  measure: 'COUNT',
  control: '',
} as const

/** A new test, under the smallest name no test of the form holds. */
export function newDraft(held: readonly DraftTest[]): DraftTest {
  const taken = new Set(held.map(({ testId }) => testId))
  let number = 1
  while (taken.has(`teste_${number}`)) number += 1
  return { ...BLANK, testId: `teste_${number}` }
}

/** A version's test as the form shows it. */
export function draftOf(test: TreatTest): DraftTest {
  const draft = { ...BLANK, testId: test.id, level: test.level, kind: test.kind }
  switch (test.kind) {
    case 'NOT_NULL':
      return { ...draft, column: test.column }
    case 'UNIQUE':
      return { ...draft, column: test.columns.join(', ') }
    case 'ACCEPTED_VALUES':
      return { ...draft, column: test.column, values: test.values.join(', ') }
    case 'RELATIONSHIP':
      return {
        ...draft,
        column: test.column,
        target: `${test.to.layer}.${test.to.table}`,
        targetColumn: test.to.column,
      }
    case 'MATCH': {
      const column = test.measure.kind === 'SUM' ? test.measure.column : ''
      return { ...draft, measure: test.measure.kind, column, control: test.control }
    }
    default:
      return test satisfies never
  }
}

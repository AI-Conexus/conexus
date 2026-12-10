import { HubFailure, sentenceOf, unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import type { TestReason } from '../tests-text.ts'
import { contractReason, TOO_MANY_TESTS, testRefusal } from '../tests-text.ts'
import { tableSentence, UNCONFIRMED_NEXT, UNCONFIRMED_WHAT } from '../text.ts'
import type { DraftTest } from './tests-draft.ts'

type Refusal = {
  /** The field the refusal shows on; null: above the button. */
  field: 'name' | 'sql' | `tests.${number}` | `tests.${number}.control` | null
  text: string
}

const ON_THE_NAME = new Set(['TREATMENT_NAME_TAKEN'])
const ON_THE_SQL = new Set([
  'TREATMENT_SQL_INVALID',
  'TREATMENT_SQL_NOT_A_QUERY',
  'TREATMENT_SQL_TEMPLATE',
  'TREATMENT_INPUT_UNQUALIFIED',
  'TREATMENT_INPUT_UNKNOWN',
  'TREATMENT_INPUT_CYCLE',
])

/** The control's SQL refusals that mean it is not one SELECT; the others say their own reason. */
const NOT_ONE_SELECT = new Set(['TREATMENT_SQL_NOT_A_QUERY', 'TREATMENT_SQL_TEMPLATE'])

/** A path of the body inside the tests: `/tests/1/to/column` is the second test's `to/column`. */
const IN_A_TEST = /^\/tests\/(\d+)(?:\/(.*))?$/

/** The Hub's sentence with the table and the place in the SQL it names. */
function located(error: HubFailure): string {
  const place =
    error.position === undefined
      ? ''
      : ` Linha ${error.position.line}, coluna ${error.position.column}.`
  const table = error.table === undefined ? '' : tableSentence(error.table)
  return `${sentenceOf(error)}${table}${place}`
}

/** The two rules only the Hub checks, told apart by the part of the test its refusal names. */
function hubReason(part: string | undefined): TestReason | null {
  if (part === 'id') return 'REPEATED_NAME'
  return part === 'control' ? 'CONTROL_READS' : null
}

/** A control the Hub reads as SQL refuses with the SQL's own codes, on the control. */
function ofTheControl(error: HubFailure, test: number): Refusal {
  const text = NOT_ONE_SELECT.has(error.code)
    ? testRefusal(test + 1, 'CONTROL_QUERY')
    : located(error)
  return { field: `tests.${test}.control`, text }
}

/** The refusal of one of the proposal's tests, on that test; null when the refusal is not of a test. */
function ofATest(error: HubFailure, tests: readonly DraftTest[]): Refusal | null {
  const [, place, part] = IN_A_TEST.exec(error.path ?? '') ?? []
  if (error.test !== undefined) {
    if (ON_THE_SQL.has(error.code)) return ofTheControl(error, error.test)
    return { field: `tests.${error.test}`, text: testRefusal(error.test + 1, hubReason(part)) }
  }
  // The list itself is refused only for being over its limit, which no one test is to blame for.
  if (error.path === '/tests') return { field: null, text: TOO_MANY_TESTS }
  if (place !== undefined) {
    const at = Number(place)
    return {
      field: at < tests.length ? `tests.${at}` : null,
      text: testRefusal(at + 1, contractReason(part ?? '')),
    }
  }
  if (error.code !== 'TREATMENT_INPUT_UNKNOWN') return null
  // The Hub checks the tests' relations before the SQL's tables and names only the table.
  const related = tests.findIndex(
    ({ kind, target }) => kind === 'RELATIONSHIP' && target === error.table,
  )
  return related === -1 ? null : { field: `tests.${related}`, text: located(error) }
}

/** Where a refusal of a proposal shows: on the test or the field it blames; above the button otherwise. */
export function refusalOf(error: unknown, tests: readonly DraftTest[]): Refusal {
  const sentence = writeFailureText(error, unconfirmedText(UNCONFIRMED_WHAT, UNCONFIRMED_NEXT))
  if (!(error instanceof HubFailure) || error.outcomeUnknown) return { field: null, text: sentence }
  const test = ofATest(error, tests)
  if (test !== null) return test
  if (ON_THE_NAME.has(error.code)) return { field: 'name', text: sentenceOf(error) }
  if (ON_THE_SQL.has(error.code)) return { field: 'sql', text: located(error) }
  return { field: null, text: sentence }
}

import { TREATMENT_TESTS_MAX } from '@conexus/hub-api'
import { HubFailure, sentenceOf, unconfirmedText, writeFailureText } from '../../platform/hub.ts'
import type { DraftTest } from './tests-draft.ts'
import { testRefusal } from './tests-text.ts'
import { tableSentence, UNCONFIRMED_NEXT, UNCONFIRMED_WHAT } from './text.ts'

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

/** The path of a body the contract refused: `/tests/1/column` is the second test, `/tests` alone the list over its limit. */
const IN_THE_TESTS = /^\/tests(?:\/(\d+))?(?:\/|$)/

/** The Hub's sentence with the table and the place in the SQL it names. */
function located(error: HubFailure): string {
  const place =
    error.position === undefined
      ? ''
      : ` Linha ${error.position.line}, coluna ${error.position.column}.`
  const table = error.table === undefined ? '' : tableSentence(error.table)
  return `${sentenceOf(error)}${table}${place}`
}

/** The refusal of one of the proposal's tests, on that test; null when the refusal is not of a test. */
function ofATest(error: HubFailure, tests: readonly DraftTest[]): Refusal | null {
  if (error.test !== undefined) {
    // A control the Hub reads as SQL refuses with the SQL's own codes, on the control.
    return ON_THE_SQL.has(error.code)
      ? { field: `tests.${error.test}.control`, text: located(error) }
      : { field: `tests.${error.test}`, text: testRefusal(error.test + 1) }
  }
  const path = error.path === undefined ? null : IN_THE_TESTS.exec(error.path)
  if (path !== null) {
    const at = path[1] === undefined ? TREATMENT_TESTS_MAX : Number(path[1])
    return { field: at < tests.length ? `tests.${at}` : null, text: testRefusal(at + 1) }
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

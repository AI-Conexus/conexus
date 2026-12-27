import type { CompanyId, LakeTableName, TreatTest } from '@conexus/contracts'
import type { ReadTx } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'
import type { TreatmentReads } from './models.ts'
import { knownTablesOf, refusedUnknown } from './models.ts'
import { readModelSql } from './sql.ts'

/** `part` tells the screen which of the Hub's two rules refused the test; the pointer holds no input. */
function invalid(test: number, part: 'id' | 'control') {
  return new Failure('TREATMENT_TEST_INVALID', {
    named: { test, path: `/tests/${test}/${part}` },
  })
}

/**
 * A control is one `SELECT` that reads only `bronze`: the SQL's own refusals, and a test index on
 * each. Gives the SQL to keep, without the final `;` that would end the query dbt wraps it in.
 */
function checkedControl(control: string, test: number): string {
  const read = readModelSql(control)
  if (read.kind === 'REFUSED') throw new Failure(read.code, { named: { ...read.detail, test } })
  if (read.inputs.some(({ layer }) => layer !== 'bronze')) throw invalid(test, 'control')
  return read.sql
}

/**
 * The tests of a proposal as they are stored, refused with the place of the first one that is not
 * accepted. The shape of
 * each (columns, ids, the count) is the contract's own; here are what it cannot say: a repeated id, a
 * control that reads past `bronze`, and a relation to a table the company lacks.
 */
export async function checkTests(
  reads: TreatmentReads,
  tx: ReadTx,
  at: Readonly<{ companyId: CompanyId; name: LakeTableName }>,
  tests: readonly TreatTest[],
): Promise<TreatTest[]> {
  const repeated = tests.findIndex(({ id }, place) => tests.findIndex((t) => t.id === id) !== place)
  if (repeated !== -1) throw invalid(repeated, 'id')
  const kept = tests.map((test, place) =>
    test.kind === 'MATCH' ? { ...test, control: checkedControl(test.control, place) } : test,
  )
  const relations = tests.flatMap((test) => (test.kind === 'RELATIONSHIP' ? [test.to] : []))
  if (relations.length === 0) return kept
  const knows = await knownTablesOf(reads, tx, at.companyId, at.name)
  const unknown = relations.find(({ layer, table }) => !knows({ layer, table }))
  if (unknown !== undefined) refusedUnknown(unknown)
  return kept
}

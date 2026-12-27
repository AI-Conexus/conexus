import { TestEnd, TestView, TreatTest } from '@conexus/contracts'

// The tests of a table as the Hub sends them, for the screen tests.
type Level = 'BLOCK' | 'WARN'

export function notNull(column: string, id = 'teste_1', level: Level = 'BLOCK'): TreatTest {
  return TreatTest.parse({ id, level, kind: 'NOT_NULL', column })
}

export function unique(columns: string[], level: Level, id = 'teste_4'): TreatTest {
  return TreatTest.parse({ id, level, kind: 'UNIQUE', columns })
}

export function accepted(column: string, values: string[], id = 'teste_1'): TreatTest {
  return TreatTest.parse({ id, level: 'BLOCK', kind: 'ACCEPTED_VALUES', column, values })
}

export function exists(
  column: string,
  layer: 'silver' | 'gold',
  table: string,
  id = 'teste_3',
  level: Level = 'WARN',
): TreatTest {
  const to = { layer, table, column }
  return TreatTest.parse({ id, level, kind: 'RELATIONSHIP', column, to })
}

export function match(
  measure: { kind: 'COUNT' } | { kind: 'SUM'; column: string },
  id = 'teste_6',
  control = 'select count(*) from bronze.sankhya__notas',
): TreatTest {
  return TreatTest.parse({ id, level: 'BLOCK', kind: 'MATCH', measure, control })
}

/** A test's end; the id is filled with the test's by the view. */
export function endOf(outcome: 'PASS' | 'FAIL' | 'ERROR', failures = 1, id = 'teste_1') {
  return TestEnd.parse(outcome === 'FAIL' ? { id, outcome, failures } : { id, outcome })
}

function viewOf(test: TreatTest, origin: 'MOLD' | 'VERSION', last: TestEnd | null): TestView {
  return TestView.parse({ test, origin, last: last && { ...last, id: test.id } })
}

export function moldView(test: TreatTest, last: TestEnd | null): TestView {
  return viewOf(test, 'MOLD', last)
}

export function versionView(test: TreatTest, last: TestEnd | null): TestView {
  return viewOf(test, 'VERSION', last)
}

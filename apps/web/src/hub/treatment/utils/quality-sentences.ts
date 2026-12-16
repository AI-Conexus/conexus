import type { TestEnd, TestLevel, TestView, TreatedTable, TreatTest } from '@conexus/hub-api'
import { TREATMENT_TESTS_MAX } from '@conexus/hub-api'
import { clockOf, count } from '../../../platform/dates.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { layerName } from '../../../platform/lake-layers.ts'
import { runText } from './run-sentences.ts'

export function testNumber(number: number): string {
  return i18n.t('treatment:tests.number', { number })
}

export function removeName(number: number): string {
  return i18n.t('treatment:tests.removeNumber', { number })
}

const REASONS = {
  REPEATED_NAME: 'treatment:tests.reason.repeatedName',
  COLUMN: 'treatment:tests.reason.column',
  CONTROL_READS: 'treatment:tests.reason.controlReads',
  CONTROL_QUERY: 'treatment:tests.reason.controlQuery',
} as const
export type TestReason = keyof typeof REASONS

export function tooManyTests(): string {
  return i18n.t('treatment:tests.tooMany', { max: TREATMENT_TESTS_MAX })
}

/** "Confira o teste <n>: <motivo>.", with the test's number from 1; with no reason to say, the Hub's own phrase. */
export function testRefusal(number: number, reason: TestReason | null): string {
  if (reason === null) return i18n.t('failures:TREATMENT_TEST_INVALID.numbered', { number })
  return i18n.t('treatment:tests.check_refusal', {
    number,
    reason: i18n.t(REASONS[reason], { layer: layerName('bronze') }),
  })
}

/**
 * Why the contract refuses a test, by the part of it that is wrong (`column`, `to/column`); null when
 * no reason fits, such as a `__` in the id or an accepted value.
 */
export function contractReason(part: string): TestReason | null {
  const [field, inner] = part.split('/')
  if (field === 'column' || field === 'columns' || inner === 'column') return 'COLUMN'
  return field === 'control' ? 'CONTROL_QUERY' : null
}

const LEVELS = {
  BLOCK: 'treatment:tests.level.block',
  WARN: 'treatment:tests.level.warn',
} as const satisfies Record<TestLevel, string>

export function levelName(level: TestLevel): string {
  return i18n.t(LEVELS[level])
}

export function levelItems() {
  return (['BLOCK', 'WARN'] as const).map((value) => ({ value, label: levelName(value) }))
}

const KINDS = {
  NOT_NULL: 'treatment:tests.kind.notNull',
  UNIQUE: 'treatment:tests.kind.unique',
  ACCEPTED_VALUES: 'treatment:tests.kind.accepted',
  RELATIONSHIP: 'treatment:tests.kind.relationship',
  MATCH: 'treatment:tests.check',
} as const satisfies Record<TreatTest['kind'], string>

export function kindName(kind: TreatTest['kind']): string {
  return i18n.t(KINDS[kind])
}

/** What the Conferência compares, as the sentence the control's number ends. */
export function matchSentence(measure: 'COUNT' | 'SUM', column: string): string {
  return measure === 'COUNT'
    ? i18n.t('treatment:tests.countMatches')
    : i18n.t('treatment:tests.sumMatches', { column })
}

type Target = Extract<TreatTest, { kind: 'RELATIONSHIP' }>['to']

/** A treated table is called by its label, a business table by its name. */
export function tableNamed(tables: readonly TreatedTable[], to: Pick<Target, 'layer' | 'table'>) {
  if (to.layer !== 'silver') return to.table
  const found = tables.find((one) => one.layer === 'silver' && one.name === to.table)
  return found?.layer === 'silver' ? textOf(found.label) : to.table
}

export function testName(test: TreatTest, tables: readonly TreatedTable[]): string {
  switch (test.kind) {
    case 'NOT_NULL':
      return `${test.column}: ${kindName(test.kind)}`
    case 'UNIQUE':
      return `${test.columns.join(', ')}: ${kindName(test.kind)}`
    case 'ACCEPTED_VALUES':
      return `${test.column}: ${kindName(test.kind)} ${test.values.join(', ')}`
    case 'RELATIONSHIP':
      return `${test.column}: ${kindName(test.kind)} ${tableNamed(tables, test.to)}`
    case 'MATCH':
      return test.measure.kind === 'COUNT'
        ? i18n.t('treatment:tests.name.checkCount')
        : i18n.t('treatment:tests.name.checkSum', { column: test.measure.column })
    default:
      return test satisfies never
  }
}

/** The rule a test keeps, as the sentence the Qualidade tab says it in (capture r3-tabela-qualidade). */
export function ruleSentence(test: TreatTest, tables: readonly TreatedTable[]): string {
  switch (test.kind) {
    case 'NOT_NULL':
      return i18n.t('treatment:tests.rule.notNull', { column: test.column })
    case 'UNIQUE':
      return i18n.t('treatment:tests.rule.unique', {
        count: test.columns.length,
        columns: test.columns.join(', '),
      })
    case 'ACCEPTED_VALUES':
      return i18n.t('treatment:tests.rule.accepted', {
        column: test.column,
        values: test.values.join(', '),
      })
    case 'RELATIONSHIP':
      return i18n.t('treatment:tests.rule.relationship', {
        column: test.column,
        table: tableNamed(tables, test.to),
      })
    case 'MATCH':
      return test.measure.kind === 'COUNT'
        ? i18n.t('treatment:tests.rule.checkCount')
        : i18n.t('treatment:tests.rule.checkSum', { column: test.measure.column })
    default:
      return test satisfies never
  }
}

function failedWith(test: TreatTest, failures: number): string {
  // The Conferência compares two numbers: there is no count of rows to say.
  if (test.kind === 'MATCH') return i18n.t('treatment:tests.result.mismatch')
  return i18n.t(
    test.level === 'WARN' ? 'treatment:tests.result.warned' : 'treatment:tests.result.failed',
    { count: failures, rows: count(failures) },
  )
}

export function resultText(test: TreatTest, last: TestEnd | null): string {
  if (last === null) return i18n.t('treatment:tests.result.notRun')
  switch (last.outcome) {
    case 'PASS':
      return i18n.t('treatment:tests.result.passed')
    case 'FAIL':
      return failedWith(test, last.failures)
    case 'ERROR':
      return i18n.t('treatment:tests.result.error')
    default:
      return last satisfies never
  }
}

/** The first test, in the table's own order, that kept the table from swapping. */
function holding(tests: readonly TestView[]): TestView | undefined {
  return tests.find(
    ({ test, last }) => test.level === 'BLOCK' && last !== null && last.outcome !== 'PASS',
  )
}

/** The other table a blocking relationship of this one checks against that did not swap either. */
function awaited(table: TreatedTable, tables: readonly TreatedTable[]): string | null {
  for (const { test } of table.tests) {
    if (test.kind !== 'RELATIONSHIP' || test.level !== 'BLOCK') continue
    const { to } = test
    const target = tables.find((one) => one.layer === to.layer && one.name === to.table)
    if (target !== undefined && target !== table && target.lastRun?.status !== 'BUILT')
      return tableNamed(tables, to)
  }
  return null
}

/** A table that passed its own tests and waits for another one. */
function waitingText(table: TreatedTable, tables: readonly TreatedTable[]): string | null {
  const name = awaited(table, tables)
  if (name === null) return null
  if (table.lastBuiltAt === null)
    return i18n.t('treatment:tests.noVersionYetWaiting', { table: name })
  const held = i18n.t('treatment:tests.held', { clock: clockOf(table.lastBuiltAt) })
  return i18n.t('treatment:tests.heldWaiting', { held, table: name })
}

function heldText(table: TreatedTable, tables: readonly TreatedTable[]): string | null {
  const first = holding(table.tests)
  const waiting = first === undefined ? waitingText(table, tables) : null
  if (waiting !== null) return waiting
  const name =
    first === undefined
      ? null
      : first.test.kind === 'MATCH'
        ? i18n.t('treatment:tests.check')
        : testName(first.test, tables)
  if (table.lastBuiltAt === null)
    return name === null ? null : i18n.t('treatment:tests.noVersionYet', { test: name })
  const held = i18n.t('treatment:tests.held', { clock: clockOf(table.lastBuiltAt) })
  return first === undefined || name === null
    ? held
    : i18n.t('treatment:tests.heldBy', {
        held,
        test: name,
        result: resultText(first.test, first.last),
      })
}

function warnedText(warnings: number): string | null {
  if (warnings === 0) return null
  return i18n.t('treatment:tests.swappedWithWarnings', { count: warnings })
}

/** What a table's page says under its title when the last run did not simply swap it; null when it did. */
export function noteOf(table: TreatedTable, tables: readonly TreatedTable[]): string | null {
  const run = table.lastRun
  if (run?.status === 'HELD') return heldText(table, tables)
  if (run?.status === 'BUILT')
    return warnedText((run.tests ?? []).filter((end) => end.outcome !== 'PASS').length)
  return swapFailed(table) ? runText(run) : null
}

/** What a treated table's pages say of its last run, when it did not simply swap the table: a failed run once, as a failure, and a hold or the warnings as a note. */
export type Notice = { kind: 'failed' | 'note'; text: string }

export function noticeOf(table: TreatedTable, tables: readonly TreatedTable[]): Notice | null {
  if (table.lastRun?.status === 'FAILED') return { kind: 'failed', text: runText(table.lastRun) }
  const text = noteOf(table, tables)
  return text === null ? null : { kind: 'note', text }
}

/** A swap that failed says the same on the header as on the last run's line, so the line is left out. */
function swapFailed({ lastRun }: Pick<TreatedTable, 'lastRun'>): boolean {
  return lastRun?.status === 'FAILED' && lastRun.failure === 'TREAT_SWAP_FAILED'
}

/** The line of a table in a list: a built one keeps its rows and hour and says its warnings after them. */
export function rowText(table: TreatedTable, tables: readonly TreatedTable[]): string {
  const run = runText(table.lastRun)
  const note = noteOf(table, tables)
  if (note === null) return run
  return table.lastRun?.status === 'BUILT' ? `${run} · ${note}` : note
}

/** Whether a run's line is bad news, which shows in red. */
export function isBad(table: TreatedTable): boolean {
  return table.lastRun?.status === 'FAILED' || table.lastRun?.status === 'HELD'
}

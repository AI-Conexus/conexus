import type { TestEnd, TestLevel, TestView, TreatedTable, TreatTest } from '@conexus/hub-api'
import { TREATMENT_TESTS_MAX } from '@conexus/hub-api'
import { clockOf, count } from '../../platform/dates.ts'
import { i18n, textOf } from '../../platform/i18n.ts'
import { runText } from './text.ts'

/** The words of the tests of a table, on its row, its page, its Qualidade tab, the form and the Ligar card. */
export const TESTS = 'Testes'
export const NO_TESTS = 'Esta tabela não tem testes.'
export const WITHOUT_TESTS = 'Sem testes'
export const FROM_MOLD = 'do molde'
export const CHECK = 'Conferência'
export const NO_TEST = 'Nenhum teste'
export const ADD_TEST = 'Acrescentar teste'
export const REMOVE = 'Remover'
export const KIND_LABEL = 'Tipo'
export const LEVEL_LABEL = 'Nível'
export const COLUMN_LABEL = 'Coluna'
export const COLUMNS_LABEL = 'Colunas'
export const ACCEPTED_LABEL = 'Valores aceitos'
export const TABLE_LABEL = 'Tabela'
export const TARGET_COLUMN_LABEL = 'Coluna na tabela'

export function testNumber(number: number): string {
  return `Teste ${number}`
}

export function removeName(number: number): string {
  return `${REMOVE} teste ${number}`
}

const REASONS = {
  REPEATED_NAME: 'outro teste já usa este nome',
  COLUMN: 'o nome da coluna não é válido',
  CONTROL_READS: 'a conferência só pode ler tabelas do Bronze',
  CONTROL_QUERY: 'a conferência precisa ser uma única consulta SELECT',
} as const
export type TestReason = keyof typeof REASONS

export const TOO_MANY_TESTS = `Uma tabela pode ter até ${TREATMENT_TESTS_MAX} testes.`

/** "Confira o teste <n>: <motivo>.", with the test's number from 1; with no reason to say, the Hub's own phrase. */
export function testRefusal(number: number, reason: TestReason | null): string {
  if (reason !== null) return `Confira o teste ${number}: ${REASONS[reason]}.`
  return i18n.t('failures:TREATMENT_TEST_INVALID.numbered', { number })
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
export const LEVELS = { BLOCK: 'Trava', WARN: 'Avisa' } as const satisfies Record<TestLevel, string>

export const KINDS = {
  NOT_NULL: 'não vazio',
  UNIQUE: 'único',
  ACCEPTED_VALUES: 'valores aceitos',
  RELATIONSHIP: 'existe em',
  MATCH: CHECK,
} as const satisfies Record<TreatTest['kind'], string>

/** What the Conferência compares, as the sentence the control's number ends. */
export function matchSentence(measure: 'COUNT' | 'SUM', column: string): string {
  return measure === 'COUNT' ? 'A contagem bate com' : `A soma de ${column} bate com`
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
      return `${test.column}: ${KINDS.NOT_NULL}`
    case 'UNIQUE':
      return `${test.columns.join(', ')}: ${KINDS.UNIQUE}`
    case 'ACCEPTED_VALUES':
      return `${test.column}: ${KINDS.ACCEPTED_VALUES} ${test.values.join(', ')}`
    case 'RELATIONSHIP':
      return `${test.column}: ${KINDS.RELATIONSHIP} ${tableNamed(tables, test.to)}`
    case 'MATCH':
      return test.measure.kind === 'COUNT'
        ? `${CHECK}: contagem`
        : `${CHECK}: soma de ${test.measure.column}`
    default:
      return test satisfies never
  }
}

function failedWith(test: TreatTest, failures: number): string {
  // The Conferência compares two numbers: there is no count of rows to say.
  if (test.kind === 'MATCH') return 'Falhou: o número não bateu'
  const said = test.level === 'WARN' ? 'Avisou' : 'Falhou'
  return `${said}: ${count(failures)} ${failures === 1 ? 'linha' : 'linhas'}`
}

export function resultText(test: TreatTest, last: TestEnd | null): string {
  if (last === null) return 'Não rodou'
  switch (last.outcome) {
    case 'PASS':
      return 'Passou'
    case 'FAIL':
      return failedWith(test, last.failures)
    case 'ERROR':
      return 'Deu erro ao rodar'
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

function heldText(table: TreatedTable, tables: readonly TreatedTable[]): string | null {
  const first = holding(table.tests)
  const name =
    first === undefined ? null : first.test.kind === 'MATCH' ? CHECK : testName(first.test, tables)
  if (table.lastBuiltAt === null) return name === null ? null : `Ainda sem versão: ${name} falhou`
  const stays = `Travada: segue a versão das ${clockOf(table.lastBuiltAt)}`
  return first === undefined ? stays : `${stays} · ${name}: ${resultText(first.test, first.last)}`
}

function warnedText(warnings: number): string | null {
  if (warnings === 0) return null
  return `Trocou, com ${warnings} ${warnings === 1 ? 'aviso' : 'avisos'}`
}

/** What a table's page says under its title when the last run did not simply swap it; null when it did. */
export function noteOf(table: TreatedTable, tables: readonly TreatedTable[]): string | null {
  const run = table.lastRun
  if (run?.status === 'HELD') return heldText(table, tables)
  if (run?.status === 'BUILT')
    return warnedText((run.tests ?? []).filter((end) => end.outcome !== 'PASS').length)
  return swapFailed(table) ? runText(run) : null
}

/** A swap that failed says the same on the header as on the last run's line, so the line is left out. */
export function swapFailed({ lastRun }: Pick<TreatedTable, 'lastRun'>): boolean {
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

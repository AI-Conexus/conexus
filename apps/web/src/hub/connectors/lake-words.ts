import type {
  LakeColumnKind,
  LakeFullRead,
  LakeInterval,
  LakeRetriedCode,
  LakeRun,
  LakeTableMissing,
  LakeTablesOfConnection,
  LakeTableTotals,
  LocalizedText,
} from '@conexus/hub-api'
import { LAKE_ATTEMPTS, LAKE_FULL_READS, LAKE_INTERVALS } from '@conexus/hub-api'
import { clockOf, count } from '../../platform/dates.ts'
import { i18n, textOf } from '../../platform/i18n.ts'

const INTERVAL_LABELS = {
  '15m': '15 min',
  '30m': '30 min',
  '1h': '1 h',
  '2h': '2 h',
  '6h': '6 h',
  '24h': '24 h',
  MANUAL: 'Só manual',
} as const satisfies Record<LakeInterval, string>

export function intervalText(interval: LakeInterval): string {
  return INTERVAL_LABELS[interval]
}

/** The choices of the interval select, "Só manual" last. */
export const INTERVAL_ITEMS = LAKE_INTERVALS.map((value) => ({
  value,
  label: INTERVAL_LABELS[value],
}))

const FULL_READ_LABELS = {
  WEEKLY: 'Todo domingo de madrugada',
  OFF: 'Desligada',
} as const satisfies Record<LakeFullRead, string>

export function fullReadText(fullRead: LakeFullRead): string {
  return FULL_READ_LABELS[fullRead]
}

export const FULL_READ_ITEMS = LAKE_FULL_READS.map((value) => ({
  value,
  label: FULL_READ_LABELS[value],
}))

type Mode = LakeTablesOfConnection['tables'][number]['mode']

/** How a table is read, said as the card words it: "Só o que mudou, por DTALTER", "Janela por mês, por X" or "Inteira". */
export function modeText(mode: Mode): string {
  switch (mode.kind) {
    case 'CHANGED':
      return `Só o que mudou, por ${mode.column}`
    case 'WINDOW':
      return `Janela por mês, por ${mode.column}`
    case 'FULL':
      return 'Inteira'
  }
}

/** A day of the lake's `YYYY-MM-DD` as the person reads it: "24/11/2021". */
export function isoDayText(day: string): string {
  const [year, month, date] = day.split('-')
  return `${date}/${month}/${year}`
}

type Failed = Extract<LakeRun, { outcome: 'ERROR' }>

/** What happened, in the failures the Hub tries again; what comes next is said by the round. */
const OUTAGES = {
  COPY_LAKE_UNAVAILABLE: () => 'A AWS não iniciou a cópia',
  COPY_TASK_LOST: () => 'A cópia parou antes de terminar',
  COPY_LAKE_WRITE_FAILED: () => 'Não deu para gravar no lago',
  COPY_SOURCE_UNREACHABLE: (system) => `${system} não respondeu`,
} as const satisfies Record<LakeRetriedCode, (system: string) => string>

const PLAIN_TYPES = {
  text: 'texto',
  bigint: 'número inteiro',
  date: 'data',
  timestamp: 'data e hora',
  boolean: 'sim ou não',
  binary: 'arquivo',
} as const satisfies Record<Exclude<LakeColumnKind['type'], 'numeric'>, string>

/** A column's type as the person reads it: "número inteiro", "número com 2 casas decimais", "texto". */
export function columnKindText({ type, decimal }: LakeColumnKind): string {
  if (type !== 'numeric') return PLAIN_TYPES[type]
  if (decimal === null) return 'número decimal'
  if (decimal.scale === 0) return 'número sem casas decimais'
  return decimal.scale === 1
    ? 'número com 1 casa decimal'
    : `número com ${decimal.scale} casas decimais`
}

/** The button that reads tables whole again: the confirmation of "Ler tudo de novo", and the one on a table whose column changed type. */
export const READ_AGAIN_CONFIRM = 'Ler de novo'

/** Founder, 2026-12-09 (#1943): the column, what it was and is, and the button that brings the table back. */
function changedColumnText(run: Failed, system: string, where: string | null): string {
  const others = 'As outras tabelas foram atualizadas.'
  const column = run.changedColumn
  if (column === null || where === null) return `Uma coluna mudou de tipo no ${system}. ${others}`
  const was = columnKindText(column.from)
  const is = columnKindText(column.to)
  return `A coluna ${column.name} mudou de tipo no ${system}: era ${was}, agora é ${is}. Para trazer a tabela com o tipo novo, clique ${READ_AGAIN_CONFIRM} em ${where}. ${others}`
}

/**
 * What a screen knows beside the round: `weekly`, the copy reads every table whole on Sunday, which
 * brings back a table whose column changed type; `label`, the name a person gave the table the
 * round stopped on, which the founder's texts use in place of its lake name.
 */
export type Said = Readonly<{ weekly?: boolean; label?: string | null }>

/** The label of the table the round stopped on, among the tables a screen shows. */
export function labelOf(
  run: Failed,
  tables: readonly Readonly<{ name: string; label: LocalizedText }>[],
): string | null {
  const stopped = tables.find((table) => table.name === run.failedTable)
  return stopped === undefined ? null : textOf(stopped.label)
}

function whereOf(run: Failed, said: Said): string | null {
  return run.failedTable === null ? null : (said.label ?? run.failedTable)
}

const RUN_FAILURES = {
  COPY_PUBLISH_FAILED: () =>
    'Não deu para entregar uma tabela a um app. O lago está em dia; a próxima rodada tenta de novo.',
  COPY_SOURCE_NEEDS_REAUTH: (system) =>
    `${system} recusou o login da ligação. Reconecte a ligação.`,
  COPY_SOURCE_REFUSED: (system) => `${system} recusou a leitura.`,
  COPY_SOURCE_UNREADABLE: (system) =>
    `${system} respondeu algo que o Conexus não entende. A próxima rodada tenta de novo.`,
  // "uma tabela": until #1702 every table of the failed round shows this sentence.
  COPY_SOURCE_EMPTIED: (system) =>
    `${system} devolveu uma tabela sem nenhuma linha. O lago guardou as linhas dela e atualizou as outras tabelas. A próxima rodada lê de novo.`,
  COPY_SOURCE_NOT_SERVED: (system) =>
    i18n.t('connectors:runNotServed', { system, tab: i18n.t('connectors:tablesTab') }),
  COPY_COLUMN_TYPE_CHANGED: (system, run, said) => {
    const text = changedColumnText(run, system, whereOf(run, said))
    return said.weekly === true ? `${text} A leitura inteira de domingo também resolve.` : text
  },
} as const satisfies Record<
  Exclude<Failed['code'], LakeRetriedCode>,
  (system: string, run: Failed, said: Said) => string
>

function isOutage(code: Failed['code']): code is LakeRetriedCode {
  return code in OUTAGES
}

/** What a round that ended with an error says: its code, and whether the Hub tries again. */
export function runFailureText(run: Failed, system: string, said: Said = {}): string {
  const { code } = run
  if (!isOutage(code)) return RUN_FAILURES[code](system, run, said)
  const happened = OUTAGES[code](system)
  if (run.retryAt !== null)
    return `${happened}. O Conexus tenta de novo às ${clockOf(run.retryAt)}.`
  const spent = run.attempt >= LAKE_ATTEMPTS ? ` em ${LAKE_ATTEMPTS} tentativas` : ''
  return `${happened}${spent}. A próxima rodada tenta de novo.`
}

/** Which try a round is, for a round that follows a failed one; null on a first one. */
export function attemptText(attempt: number): string | null {
  // Non-breaking spaces: a narrow cell wraps before the count, never inside it.
  return attempt > 1 ? `tentativa\u00a0${attempt}\u00a0de\u00a0${LAKE_ATTEMPTS}` : null
}

/** The sentence of a failed round, after where it stopped: its table by label or name, or only that it was another when the viewer does not read it. */
export function stoppedRunText(run: Failed, system: string, said: Said = {}): string {
  const where = run.hiddenTable ? 'outra tabela' : whereOf(run, said)
  const failure = runFailureText(run, system, said)
  return where === null ? failure : `Parou em ${where}. ${failure}`
}

/**
 * A whole read's totals in words. The system keeps working during the read, so it is counted before
 * and after: a lake between the two counts is normal, and outside them it is a warning.
 */
export function totalsText(
  { before, after, lake }: LakeTableTotals,
  system: string,
): Readonly<{ text: string; warning: boolean }> {
  const low = Math.min(before, after)
  const high = Math.max(before, after)
  const text =
    low === high
      ? `No ${system} ${count(low)}, no lago ${count(lake)}`
      : `No ${system}, de ${count(low)} a ${count(high)} durante a leitura; no lago, ${count(lake)}`
  if (lake >= low && lake <= high) return { text, warning: false }
  const outside =
    'Pode ser movimento durante a leitura. Se a próxima leitura inteira repetir, há linhas que não estão vindo.'
  return { text: `${text}. ${outside}`, warning: true }
}

/** What Tabelas and the link window say of a source the copy cannot read, around the connector's reason. */
export function notServedText(reason: LocalizedText): string {
  return `${i18n.t('connectors:notServed')} ${textOf(reason)} ${i18n.t('connectors:liveReadsUnchanged')}`
}

/** Why a marked table is not copied and what that changes: the one sentence Tabelas and Dados say. */
export function missingText(
  missing: LakeTableMissing,
  table: Readonly<{ label: LocalizedText; source: string }>,
  system: string,
): string {
  const named = { table: textOf(table.label), source: table.source, system }
  if (missing.kind === 'TABLE') return i18n.t('connectors:missingTable', named)
  const list = { ...named, parent: textOf(missing.parent) }
  return missing.weekly
    ? i18n.t('connectors:missingListWeekly', list)
    : i18n.t('connectors:missingListByHand', {
        ...list,
        button: i18n.t('connectors:readEverythingAgain'),
      })
}

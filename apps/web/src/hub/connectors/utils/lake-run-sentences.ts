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
} from '@conexus/contracts'
import { LAKE_ATTEMPTS, LAKE_FULL_READS, LAKE_INTERVALS } from '@conexus/contracts'
import { clockOf, count } from '../../../platform/dates.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'

// The hours and minutes read the same in both languages.
const INTERVAL_HOURS = {
  '15m': '15 min',
  '30m': '30 min',
  '1h': '1 h',
  '2h': '2 h',
  '6h': '6 h',
  '24h': '24 h',
} as const satisfies Record<Exclude<LakeInterval, 'MANUAL'>, string>

export function intervalText(interval: LakeInterval): string {
  return interval === 'MANUAL' ? i18n.t('connectors:interval.manual') : INTERVAL_HOURS[interval]
}

/** How often the copy runs: "a cada 15 min", or the word for a copy only a person starts. */
export function everyText(interval: LakeInterval): string {
  return interval === 'MANUAL'
    ? intervalText(interval)
    : i18n.t('copies:sources.facts.every', { interval: intervalText(interval) })
}

/** The choices of the interval select, "Só manual" last. */
export function intervalItems() {
  return LAKE_INTERVALS.map((value) => ({ value, label: intervalText(value) }))
}

const FULL_READ_LABELS = {
  WEEKLY: 'connectors:fullRead.weekly',
  OFF: 'connectors:fullRead.off',
} as const satisfies Record<LakeFullRead, string>

export function fullReadText(fullRead: LakeFullRead): string {
  return i18n.t(FULL_READ_LABELS[fullRead])
}

export function fullReadItems() {
  return LAKE_FULL_READS.map((value) => ({ value, label: fullReadText(value) }))
}

type Mode = LakeTablesOfConnection['tables'][number]['mode']

/** How a table is read, said as the card words it: "Só o que mudou, por DTALTER", "Janela por mês, por X" or "Inteira". */
export function modeText(mode: Mode): string {
  switch (mode.kind) {
    case 'CHANGED':
      return i18n.t('connectors:mode.changed', { column: mode.column })
    case 'WINDOW':
      return i18n.t('connectors:mode.window', { column: mode.column })
    case 'FULL':
      return i18n.t('connectors:mode.full')
  }
}

/** A day of the lake's `YYYY-MM-DD` as the person reads it: "24/11/2021". */
export function isoDayText(day: string): string {
  const [year, month, date] = day.split('-')
  return `${date}/${month}/${year}`
}

type Failed = Extract<LakeRun, { outcome: 'ERROR' }>
/** What a failure's sentence reads of its round. */
type FailedColumn = Pick<Failed, 'changedColumn' | 'failedTable'>

/** What happened, in the failures the Hub tries again; what comes next is said by the round. */
const OUTAGES = {
  COPY_LAKE_UNAVAILABLE: 'connectors:failure.cloudDidNotStart',
  COPY_TASK_LOST: 'connectors:failure.taskLost',
  COPY_LAKE_WRITE_FAILED: 'connectors:failure.writeFailed',
  COPY_SOURCE_UNREACHABLE: 'connectors:failure.unreachable',
  COPY_SOURCE_BRIDGE_OFFLINE: 'connectors:failure.bridgeOffline',
  COPY_SOURCE_CONNECTION_DROPPED: 'connectors:failure.connectionDropped',
} as const satisfies Record<LakeRetriedCode, string>

const PLAIN_TYPES = {
  text: 'connectors:column.text',
  bigint: 'connectors:column.bigint',
  date: 'connectors:column.date',
  timestamp: 'connectors:column.timestamp',
  boolean: 'connectors:column.boolean',
  binary: 'connectors:column.binary',
} as const satisfies Record<Exclude<LakeColumnKind['type'], 'numeric'>, string>

/** A column's type as the person reads it: "número inteiro", "número com 2 casas decimais", "texto". */
export function columnKindText({ type, decimal }: LakeColumnKind): string {
  if (type !== 'numeric') return i18n.t(PLAIN_TYPES[type])
  if (decimal === null) return i18n.t('connectors:column.decimal')
  if (decimal.scale === 0) return i18n.t('connectors:column.noPlaces')
  return i18n.t('connectors:column.places', { count: decimal.scale })
}

/** Founder, 2026-12-09 (#1943): the column, what it was and is, and the button that brings the table back. */
function changedColumnText(run: FailedColumn, system: string, where: string | null): string {
  const column = run.changedColumn
  if (column === null || where === null) return i18n.t('connectors:changed.unknown', { system })
  return i18n.t('connectors:changed.column', {
    column: column.name,
    system,
    was: columnKindText(column.from),
    is: columnKindText(column.to),
    where,
  })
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

function whereOf(run: FailedColumn, said: Said): string | null {
  return run.failedTable === null ? null : (said.label ?? run.failedTable)
}

const RUN_FAILURES = {
  COPY_PUBLISH_FAILED: () => i18n.t('connectors:failure.publish'),
  COPY_SOURCE_NEEDS_REAUTH: (system) => i18n.t('connectors:failure.needsReauth', { system }),
  COPY_SOURCE_REFUSED: (system) => i18n.t('connectors:failure.refused', { system }),
  COPY_SOURCE_UNREADABLE: (system) => i18n.t('connectors:failure.unreadable', { system }),
  // "uma tabela": until #1702 every table of the failed round shows this sentence.
  COPY_SOURCE_EMPTIED: (system) => i18n.t('connectors:failure.emptied', { system }),
  COPY_SOURCE_ADDRESS_REFUSED: () => i18n.t('connectors:failure.addressRefused'),
  COPY_SOURCE_LOGIN_REFUSED: () => i18n.t('connectors:failure.loginRefused'),
  COPY_SOURCE_TLS_REFUSED: () => i18n.t('connectors:failure.tlsRefused'),
  COPY_SOURCE_NOTHING_READABLE: () => i18n.t('connectors:failure.nothingReadable'),
  COPY_SOURCE_BRIDGE_REFUSED: () => i18n.t('connectors:failure.bridgeRefused'),
  COPY_SOURCE_NOT_SERVED: (system) =>
    i18n.t('connectors:runNotServed', { system, tab: i18n.t('connectors:tablesTab') }),
  COPY_COLUMN_TYPE_CHANGED: (system, run, said) => {
    const text = changedColumnText(run, system, whereOf(run, said))
    return said.weekly === true ? i18n.t('connectors:changed.sunday', { text }) : text
  },
} as const satisfies Record<
  Exclude<Failed['code'], LakeRetriedCode>,
  (system: string, run: FailedColumn, said: Said) => string
>

function isOutage(code: Failed['code']): code is LakeRetriedCode {
  return code in OUTAGES
}

/** What a round that ended with an error says: its code, and whether the Hub tries again. */
export function runFailureText(run: Failed, system: string, said: Said = {}): string {
  const { code } = run
  if (!isOutage(code)) return RUN_FAILURES[code](system, run, said)
  const outage = i18n.t(OUTAGES[code], { system })
  const name = code === 'COPY_LAKE_WRITE_FAILED' ? run.system?.code : null
  const happened = name ? `${outage} (${name})` : outage
  if (run.retryAt !== null)
    return i18n.t('connectors:failure.retryAt', { happened, clock: clockOf(run.retryAt) })
  return run.attempt >= LAKE_ATTEMPTS
    ? i18n.t('connectors:failure.spent', { happened, attempts: LAKE_ATTEMPTS })
    : i18n.t('connectors:failure.nextRun', { happened })
}

/** The sentence of a discovery that did not work: it is never tried again by itself (criterion 38). */
const DISCOVERY = {
  COPY_SOURCE_UNREACHABLE: 'connectors:database.failure.unreachable',
  COPY_SOURCE_BRIDGE_OFFLINE: 'connectors:database.failure.bridgeOffline',
  COPY_SOURCE_CONNECTION_DROPPED: 'connectors:database.failure.connectionDropped',
  COPY_SOURCE_REFUSED: 'connectors:database.failure.refused',
} as const

function isDiscoveryCode(code: string): code is keyof typeof DISCOVERY {
  return Object.hasOwn(DISCOVERY, code)
}

export function discoveryFailureText(code: Failed['code'], system: string): string {
  if (isDiscoveryCode(code)) return i18n.t(DISCOVERY[code])
  return isOutage(code)
    ? `${i18n.t(OUTAGES[code], { system })}.`
    : RUN_FAILURES[code](system, { changedColumn: null, failedTable: null }, {})
}

/** Which try a round is, for a round that follows a failed one; null on a first one. */
export function attemptText(attempt: number): string | null {
  // The catalogs join it with non-breaking spaces: a narrow cell wraps before it, never inside it.
  return attempt > 1 ? i18n.t('connectors:attempt', { attempt, attempts: LAKE_ATTEMPTS }) : null
}

/** The sentence of a failed round, after where it stopped: its table by label or name, or only that it was another when the viewer does not read it. */
export function stoppedRunText(run: Failed, system: string, said: Said = {}): string {
  const where = run.hiddenTable ? i18n.t('connectors:stoppedRun.otherTable') : whereOf(run, said)
  const failure = runFailureText(run, system, said)
  return where === null ? failure : i18n.t('connectors:stoppedRun.text', { where, failure })
}

/** The lake's own sentence about a write it refused; the task sends it only where it speaks of names (S41). */
export function lakeAnswerText(run: Failed): string | null {
  const answer = run.code === 'COPY_LAKE_WRITE_FAILED' ? run.system : null
  return answer?.code && answer.message
    ? i18n.t('connectors:lakeAnswered', { message: answer.message })
    : null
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
      ? i18n.t('connectors:totals.same', { system, source: count(low), lake: count(lake) })
      : i18n.t('connectors:totals.range', {
          system,
          low: count(low),
          high: count(high),
          lake: count(lake),
        })
  if (lake >= low && lake <= high) return { text, warning: false }
  return { text: i18n.t('connectors:totals.outside', { totals: text }), warning: true }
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

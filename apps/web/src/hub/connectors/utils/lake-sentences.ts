import type {
  LakeCopyRunTable,
  LakeTableProgress,
  LakeTablesOfConnection,
} from '@conexus/contracts'
import { CONNECTION_LINK_MINUTES } from '@conexus/contracts'
import { count, lengthText } from '../../../platform/dates.ts'
import { unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { isoDayText } from './lake-run-sentences.ts'

/** What a cell with nothing to say shows, in both languages. */
export const NO_VALUE = '—'

/** The steps of the window "Ligar", in order. */
/** A save whose end the browser did not see is never said as failed (code C37): the screen reads again and shows what stands. */
export function saveFailureText(error: unknown): string {
  return writeFailureText(
    error,
    unconfirmedText(
      i18n.t('connectors:unconfirmed.save'),
      i18n.t('connectors:unconfirmed.seeStored'),
    ),
  )
}

export function stepNames(): string[] {
  return [
    i18n.t('connectors:steps.access'),
    i18n.t('connectors:steps.testing'),
    i18n.t('connectors:steps.what'),
    i18n.t('connectors:steps.when'),
  ]
}

export function phoneStepText(step: number | null): string {
  const steps = stepNames()
  const name = step === null ? undefined : steps[step]
  return name === undefined
    ? i18n.t('connectors:steps.linked')
    : i18n.t('connectors:steps.phone', { step: (step ?? 0) + 1, total: steps.length, name })
}

/** What happens after the link is sent; who cannot choose what to copy is told whom to ask instead of where to click. */
export function linkNextText(mayManageCopies: boolean): string {
  return i18n.t(mayManageCopies ? 'connectors:send.next' : 'connectors:send.nextAsk')
}

export function linkValidText(expiresAt: string, clock: (instant: string) => string): string {
  return i18n.t('connectors:send.validUntil', { clock: clock(expiresAt) })
}

export function columnsText(columns: number): string {
  return i18n.t('connectors:pick.columns', { count: columns })
}

export function markedText(marked: number, limited: number): string {
  const tables = i18n.t('connectors:pick.marked', { count: marked })
  if (limited === 0) return tables
  return i18n.t('connectors:pick.limited', { marked: tables, count: limited })
}

export function reviewSinceText(since: string): string {
  return since === ''
    ? `${i18n.t('connectors:since.wholeHistory')}.`
    : i18n.t('connectors:since.review', { day: isoDayText(since) })
}

export function startedText(tables: number, system: string): string {
  return i18n.t('connectors:started.text', { count: tables, system })
}

function rowsReadText(rows: number): string {
  return i18n.t('connectors:run.rows', { count: rows, rows: count(rows) })
}

/** Where a table of an open round is; with no progress the Hub does not know. */
export function runningText(progress: LakeTableProgress | null): string {
  if (progress === null) return i18n.t('connectors:run.running')
  switch (progress.state) {
    case 'QUEUED':
      return i18n.t('connectors:run.queued')
    case 'COPYING':
      return i18n.t('connectors:run.state', {
        state: i18n.t('connectors:run.copying'),
        rows: rowsReadText(progress.read),
      })
    case 'COPIED':
      return i18n.t('connectors:run.state', {
        state: i18n.t('connectors:run.copied'),
        rows: rowsReadText(progress.read),
      })
    case 'UPDATING':
      return i18n.t('connectors:run.updating')
    case 'FAILED':
      return i18n.t('connectors:run.withError')
    default:
      return progress.state satisfies never
  }
}

const TABLE_STATES = {
  QUEUED: 'connectors:run.queued',
  COPYING: 'connectors:run.copying',
  COPIED: 'connectors:run.copied',
  UPDATING: 'connectors:run.updating',
  FAILED: 'connectors:run.withError',
  STOPPED: 'connectors:run.stopped',
  NOT_REACHED: 'connectors:run.notReached',
} as const satisfies Record<NonNullable<LakeCopyRunTable['state']>, string>

/** The state of one table in the tab "Rodadas", where its rows have a column of their own. */
export function tableStateText(state: LakeCopyRunTable['state'], open: boolean): string {
  if (state === null) return open ? i18n.t('connectors:run.running') : NO_VALUE
  return i18n.t(TABLE_STATES[state])
}

/** The columns of the tab "Rodadas". */
export function runsColumns() {
  return [
    i18n.t('connectors:runs.started'),
    i18n.t('connectors:runs.length'),
    i18n.t('connectors:runs.rowsRead'),
    i18n.t('connectors:runs.state'),
  ] as const
}

/** The columns of the tables of one round. */
export function runTableColumns() {
  return [
    i18n.t('connectors:runs.table'),
    i18n.t('connectors:runs.start'),
    i18n.t('connectors:runs.end'),
    i18n.t('connectors:runs.length'),
    i18n.t('connectors:runs.rows'),
    i18n.t('connectors:runs.state'),
  ] as const
}

/** The line under a name on a phone: how long and how many rows, each only when there is one. */
export function phoneCountsText(length: string, read: number | null): string {
  const parts = [length === NO_VALUE ? null : length, read === null ? null : rowsReadText(read)]
  return parts.filter((part) => part !== null).join(' · ')
}

/** How long an open round had run when the screen last read it, so it moves with each read. */
export function runningForText(startedAt: string, readAt: number): string {
  return i18n.t('connectors:run.runningFor', {
    length: lengthText(startedAt, new Date(readAt).toISOString()),
  })
}

export function stopFirstLoadLead(tables: number): string {
  return i18n.t('connectors:stop.firstLoad', { count: tables })
}

export function sinceOfTableText(since: string): string {
  return i18n.t('connectors:since.ofTable', { day: isoDayText(since) })
}

export function sinceOfRowText(since: string): string {
  return i18n.t('connectors:since.ofRow', { day: isoDayText(since) })
}

/**
 * What saving another date did, said once saved; null when the date did not change. `weekly`: a
 * whole read comes by itself, so the date applies there without the button.
 */
export function dateEffectText(before: string, after: string, weekly: boolean): string | null {
  if (before === after) return null
  if (after !== '' && (before === '' || after > before)) {
    return i18n.t(weekly ? 'connectors:date.newerWeekly' : 'connectors:date.newer')
  }
  const since =
    after === ''
      ? i18n.t('connectors:date.fromTheStart')
      : i18n.t('connectors:date.since', { day: isoDayText(after) })
  return i18n.t(weekly ? 'connectors:date.olderWeekly' : 'connectors:date.older', { since })
}

export function leaveTitle(tables: number): string {
  return i18n.t('connectors:leave.title', { count: tables })
}

/** What a whole read changes in one table; `DATE_*` where a saved start date limits it. */
export function readAgainEffectText(
  effect: 'DATE_CHANGED' | 'DATE_WINDOW' | 'WHOLE',
  system: string,
): string {
  switch (effect) {
    case 'DATE_WINDOW':
      return i18n.t('connectors:readAgain.window')
    case 'DATE_CHANGED':
      return i18n.t('connectors:readAgain.changed', { system })
    case 'WHOLE':
      return i18n.t('connectors:readAgain.whole', { system })
  }
}

/** A connection has a copy exactly when its read has an `interval`, `MANUAL` included. */
export function unlinkText(lake: LakeTablesOfConnection | undefined, failed: boolean): string {
  if (lake === undefined) {
    return i18n.t(failed ? 'connectors:unlink.unknownFailed' : 'connectors:unlink.checking')
  }
  return i18n.t(
    lake.interval === null ? 'connectors:unlink.keys' : 'connectors:unlink.keysAndTables',
  )
}

export function linkOnceText(askedBy: string): string {
  return i18n.t('connectors:linkPage.once', { minutes: CONNECTION_LINK_MINUTES, askedBy })
}

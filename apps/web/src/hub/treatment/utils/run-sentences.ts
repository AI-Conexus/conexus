import type { ModelRunView, RunView, TableRef, VersionView } from '@conexus/hub-api'
import { TreatmentRunFailure } from '@conexus/hub-api'
import { clockOf, count, dayAndMonth, dayMonthAndHour } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { sqlNameOf } from '../../../platform/lake-folders.ts'
import { layerName } from '../../../platform/lake-layers.ts'

/** What a run's failure says: a closed set, so a new code of the Hub does not typecheck until it has its words (code C22). */
const RUN_REASONS = {
  TREAT_START_FAILED: 'treatment:reason.startFailed',
  TREAT_TASK_STOPPED: 'treatment:reason.taskStopped',
  TREAT_SPEC_INVALID: 'treatment:reason.specInvalid',
  TREAT_ENGINE_FAILED: 'treatment:reason.engineFailed',
} as const satisfies Record<TreatmentRunFailure, string>

/** A model run's failure is one of the run's codes or an Athena type, which stay open. */
function modelReasonText(code: string, line: number | null): string {
  const run = TreatmentRunFailure.safeParse(code)
  const reason = run.success
    ? i18n.t(RUN_REASONS[run.data])
    : code === 'COLUMN_NOT_FOUND'
      ? i18n.t('treatment:reason.columnNotFound')
      : i18n.t('treatment:reason.athena', { code })
  return line === null ? reason : i18n.t('treatment:reason.atLine', { reason, line })
}

/** The one failure of a model that says what the person has, not what broke: the old table stays. */
function failedText(code: string, line: number | null): string {
  if (code === 'TREAT_SWAP_FAILED') return i18n.t('treatment:run.swapFailed')
  return i18n.t('treatment:run.failed', { reason: modelReasonText(code, line) })
}

export function tableSentence(table: string): string {
  return i18n.t('treatment:tableSentence', { table })
}

export function proposalLine(number: number): string {
  return i18n.t('treatment:proposalLine', { number })
}

type Bound = { number: number; approvedBy: string | null; approvedAt: string | null }

/** The bound version without its label, for a place that already says Ligada: "v2 · ligada por Ana em 25/11". */
export function activeValue({ number, approvedBy, approvedAt }: Bound): string {
  const day = approvedAt === null ? null : dayAndMonth(approvedAt)
  if (approvedBy === null) {
    return day === null
      ? i18n.t('treatment:version.number', { number })
      : i18n.t('treatment:version.onAt', { number, day })
  }
  return day === null
    ? i18n.t('treatment:version.onBy', { number, name: approvedBy })
    : i18n.t('treatment:version.onByAt', { number, name: approvedBy, day })
}

/** The names a move swapped in a version, as SQL writes them. */
export function renamedNames({ from, to }: NonNullable<VersionView['renamed']>) {
  return { from: sqlNameOf(from.layer, from.table), to: sqlNameOf(to.layer, to.table) }
}

/**
 * Who a version is, when a move wrote it and its only change is a table's name: the one the move
 * approved itself, or a proposal still open. A proposal approved later carries its author's changes.
 */
function movedBy(
  version: Pick<VersionView, 'proposedBy' | 'proposedAt' | 'approvedBy' | 'approvedAt'>,
): string | null {
  const { approvedBy, approvedAt } = version
  if (approvedBy === null) {
    return version.proposedBy === null
      ? i18n.t('treatment:version.renamedInUnknown')
      : i18n.t('treatment:version.renamedIn', { name: version.proposedBy })
  }
  if (approvedAt === null || approvedAt !== version.proposedAt) return null
  return i18n.t('treatment:version.renamedBy', {
    name: approvedBy,
    when: dayMonthAndHour(approvedAt),
  })
}

export function versionLine(
  version: Pick<VersionView, 'proposedBy' | 'proposedAt' | 'approvedBy' | 'approvedAt' | 'renamed'>,
): string {
  const by = version.renamed === undefined ? null : movedBy(version)
  if (version.renamed !== undefined && by !== null) {
    return `${i18n.t('treatment:version.renamed', renamedNames(version.renamed))} · ${by}`
  }
  const proposed =
    version.proposedBy === null
      ? i18n.t('treatment:version.proposedUnknown', { when: dayMonthAndHour(version.proposedAt) })
      : i18n.t('treatment:version.proposed', {
          name: version.proposedBy,
          when: dayMonthAndHour(version.proposedAt),
        })
  if (version.approvedBy === null || version.approvedAt === null) return proposed
  return i18n.t('treatment:version.proposedAndOn', {
    proposed,
    name: version.approvedBy,
    when: dayMonthAndHour(version.approvedAt),
  })
}

const TABS = {
  overview: 'treatment:tabs.overview',
  columns: 'treatment:tabs.columns',
  sql: 'treatment:tabs.sql',
  quality: 'treatment:tabs.quality',
  from: 'treatment:tabs.from',
  readBy: 'treatment:tabs.readBy',
  versions: 'treatment:tabs.versions',
} as const

export function tabName(tab: keyof typeof TABS): string {
  return i18n.t(TABS[tab])
}

export function columnColumns() {
  return [
    i18n.t('treatment:columns.column'),
    i18n.t('treatment:columns.type'),
    i18n.t('treatment:columns.description'),
  ] as const
}

/** A table the SQL reads by its place: a treated table shows its label when the list gives it. */
export function refText(ref: TableRef, label: string | null = null): string {
  return `${layerName(ref.layer)} › ${ref.layer === 'silver' ? (label ?? ref.table) : ref.table}`
}

/** The line a table shows under its name: its rows and hour, why the last round did not build it, or that it waits. */
export function runText(run: ModelRunView | null): string {
  if (run === null) return i18n.t('treatment:waiting')
  switch (run.status) {
    case 'BUILT':
      return i18n.t('treatment:run.rows', { rows: count(run.rows), clock: clockOf(run.at) })
    case 'FAILED':
      return failedText(run.failure, run.line)
    case 'HELD':
      return i18n.t('treatment:run.held')
    case 'SKIPPED':
      return i18n.t('treatment:run.notRun')
    default:
      return run satisfies never
  }
}

/** The line at the top of Prata for a run that did not end well; null for one open or done. */
export function runTopText(run: RunView | null): string | null {
  if (run === null) return null
  switch (run.state) {
    case 'STARTING':
    case 'RUNNING':
    case 'DONE':
      return null
    case 'FAILED':
      return i18n.t('treatment:run.notEnded', { reason: i18n.t(RUN_REASONS[run.failure]) })
    case 'STOPPED':
      // A stopped run whose stopper is not known: no name is made up.
      return run.stoppedBy === null
        ? i18n.t('treatment:run.stopped')
        : i18n.t('treatment:run.stoppedBy', { name: run.stoppedBy.name, clock: clockOf(run.at) })
    default:
      return run satisfies never
  }
}

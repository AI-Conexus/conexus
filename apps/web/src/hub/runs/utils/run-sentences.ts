import type { DataRun, DataTreatmentRun } from '@conexus/contracts'
import { countedAs, LAKE_ATTEMPTS } from '@conexus/contracts'
import { clockOf, count, lengthText, whenOf } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'
import { intervalText } from '../../connectors/utils/lake-run-sentences.ts'

// What one run of the day says (card #2183, criteria 15 and 6): one pill per state, its name, how
// long it took and what started it. What it counts as is the contract's (`countedAs`), never here.

export type CopyRun = Extract<DataRun, { kind: 'copy' }>

export type Pill = Readonly<{ text: string; tone: 'success' | 'danger' | 'warning' | 'neutral' }>

export function idOf(run: DataRun): string {
  return run.kind === 'copy' ? run.run.id : run.id
}

export function startOf(run: DataRun): string {
  return run.kind === 'copy' ? run.run.startedAt : run.startedAt
}

function isRunning(run: DataRun): boolean {
  if (run.kind === 'copy') return run.run.outcome === 'RUNNING'
  return run.run.state === 'STARTING' || run.run.state === 'RUNNING'
}

/** The table a run's row is named by; more than one says how many others. */
export function nameOf(run: DataRun): string {
  if (run.kind === 'copy') return run.connection.name
  const [first, ...rest] = run.models
  if (first === undefined) return i18n.t('runs:treatment')
  return rest.length === 0
    ? first.name
    : i18n.t('runs:andMore', { name: first.name, count: rest.length })
}

/** The words the search field looks in: the system's name, or each table of the treatment. */
export function searchedOf(run: DataRun): string {
  if (run.kind === 'copy') return `${run.connection.name} ${run.connection.connector}`
  return run.models.map((model) => model.name).join(' ')
}

function copyPill(run: CopyRun['run']): Pill {
  switch (run.outcome) {
    case 'COMPLETE':
      return { text: i18n.t('runs:state.ok'), tone: 'success' }
    case 'ERROR':
      return { text: i18n.t('runs:state.fell', whenOf(run.endedAt)), tone: 'danger' }
    case 'RUNNING':
      return {
        text: i18n.t(run.stopping ? 'runs:state.stopping' : 'runs:state.running'),
        tone: 'neutral',
      }
    case 'INTERRUPTED':
      return { text: i18n.t('runs:state.stopped'), tone: 'neutral' }
    default:
      return run satisfies never
  }
}

function treatmentPill(run: DataTreatmentRun): Pill {
  const counted = countedAs(run)
  if (counted === 'ok') return { text: i18n.t('runs:state.ok'), tone: 'success' }
  if (counted === 'failed') {
    const fell = run.models.find((model) => model.result.status === 'FAILED')?.result.at
    if (fell === undefined && run.models.length > 0) {
      return { text: i18n.t('runs:state.held'), tone: 'warning' }
    }
    const at = fell ?? (run.run.state === 'FAILED' ? run.run.at : run.startedAt)
    return { text: i18n.t('runs:state.failed', { clock: clockOf(at) }), tone: 'danger' }
  }
  if (run.run.state === 'STARTING' || run.run.state === 'RUNNING') {
    return { text: i18n.t('runs:state.running'), tone: 'neutral' }
  }
  if (run.run.state === 'STOPPED') return { text: i18n.t('runs:state.stopped'), tone: 'neutral' }
  return { text: i18n.t('runs:state.skipped'), tone: 'neutral' }
}

export function pillOf(run: DataRun): Pill {
  return run.kind === 'copy' ? copyPill(run.run) : treatmentPill(run)
}

/** When the run ended, or now while it runs; null when the Hub recorded no end. */
function endOf(run: DataRun, now: Date): string | null {
  if (isRunning(run)) return now.toISOString()
  if (run.kind === 'copy') return run.run.outcome === 'RUNNING' ? null : run.run.endedAt
  return 'at' in run.run ? run.run.at : null
}

/** How long the run took, or for how long it has been running. */
export function durationText(run: DataRun, now = new Date()): string {
  const end = endOf(run, now)
  if (end === null) return '—'
  const length = lengthText(startOf(run), end)
  return isRunning(run) ? i18n.t('runs:since', { length }) : length
}

/** The same length in milliseconds, for the bar that compares the day's runs. */
export function durationMs(run: DataRun, now = new Date()): number {
  const end = endOf(run, now)
  return end === null ? 0 : Math.max(0, Date.parse(end) - Date.parse(startOf(run)))
}

/** The rows the run wrote: none while it runs. */
export function writtenOf(run: DataRun): number | null {
  if (run.kind === 'copy') return run.run.outcome === 'RUNNING' ? null : run.run.written
  if (isRunning(run)) return null
  return run.models.reduce(
    (sum, model) => sum + (model.result.status === 'BUILT' ? model.result.rows : 0),
    0,
  )
}

export function writtenText(run: DataRun): string {
  const written = writtenOf(run)
  return written === null ? '—' : count(written)
}

/** What started the run: who asked, else a copy's interval or retry, or a treatment's copy. */
export function triggerText(run: DataRun): string {
  if (run.requestedBy !== null) {
    return i18n.t('runs:trigger.requestedBy', { name: run.requestedBy.name })
  }
  if (run.kind === 'treatment') {
    return i18n.t(run.cause === 'COPY' ? 'runs:trigger.afterCopy' : 'runs:trigger.byPerson')
  }
  if (run.run.attempt > 1) {
    return i18n.t('runs:trigger.retry', { attempt: run.run.attempt, attempts: LAKE_ATTEMPTS })
  }
  if (run.interval === null) return '—'
  if (run.interval === 'MANUAL') return intervalText(run.interval)
  return i18n.t('runs:trigger.every', { interval: intervalText(run.interval) })
}

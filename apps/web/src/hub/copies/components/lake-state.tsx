import type { LakeRun } from '@conexus/hub-api'
import { clockOf, dayAndMonth } from '../../../platform/dates.ts'
import { NO_VALUE } from '../utils/copied-table-sentences.ts'

/** A moment in the list's short form: "02/11 10:00". */
export function whenText(instant: string): string {
  return `${dayAndMonth(instant)} ${clockOf(instant)}`
}

/** When a round ended, or a dash while it runs or before there is one. */
export function endedText(run: LakeRun | null): string {
  return run === null || run.outcome === 'RUNNING' ? NO_VALUE : whenText(run.endedAt)
}

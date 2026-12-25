import { clockOf } from '../../../platform/dates.ts'
import { freshnessText } from '../../../platform/freshness.ts'
import { i18n } from '../../../platform/i18n.ts'
import type { Source } from '../api/sources.ts'

/** A source fell when the system refused the connection or the last copy failed. */
export function isFallen({ connection, lastRun }: Source): boolean {
  if (connection.state === 'REMOVING') return false
  return connection.state === 'NEEDS_REAUTH' || lastRun?.outcome === 'ERROR'
}

/** The Estado column and the source page's line; undefined while the copy is unread. */
export function sourceStateText(source: Source): string | undefined {
  if (source.connection.state === 'REMOVING') return i18n.t('connectors:state.removing')
  const run = source.lastRun
  if (run?.outcome === 'ERROR') {
    return i18n.t('copies:sources.fell', { clock: clockOf(run.endedAt) })
  }
  if (source.connection.state === 'NEEDS_REAUTH') return i18n.t('copies:sources.refused')
  if (run === undefined) return undefined
  return freshnessText({ kind: 'bronze', lastRun: run })
}

import { freshnessText } from '../../../platform/freshness.ts'
import { standingOf, standingText } from '../../connectors/utils/connection-standing.ts'
import type { Source } from '../api/sources.ts'

/** A source fell when the system refused the connection or the last copy failed. */
export function isFallen({ connection, lastRun }: Source): boolean {
  const { kind } = standingOf(connection, lastRun)
  return kind === 'REFUSED' || kind === 'COPY_FAILED'
}

/** The Estado column and the source page's line; undefined while the copy is unread. */
export function sourceStateText({ connection, entry, lastRun }: Source): string | undefined {
  const asked = standingText(standingOf(connection, lastRun), entry.auth)
  if (asked !== null) return asked
  if (lastRun === undefined) return undefined
  return freshnessText({ kind: 'bronze', lastRun })
}

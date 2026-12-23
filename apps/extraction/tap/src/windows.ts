import type { ListRead, TableFilter } from '@conexus/connectors'

const DAY_MS = 24 * 60 * 60_000

/**
 * The windows of a read with no saved point: `days` days each, from `start` to `end`, the last one
 * cut at `end`, each from its start to before its end (Airbyte's `DatetimeBasedCursor` `step`). A
 * first read of years of rows then asks the source a bounded span at a time.
 */
export function windowsOf(
  a: Readonly<{
    column: string
    window: NonNullable<ListRead['window']>
    start: string | null
    end: number
  }>,
): readonly TableFilter[] {
  const step = a.window.days * DAY_MS
  const filters: TableFilter[] = []
  for (let from = Date.parse(a.start ?? a.window.origin); from < a.end; from += step) {
    const after = new Date(from).toISOString()
    const before = new Date(Math.min(from + step, a.end)).toISOString()
    filters.push({ kind: 'BETWEEN', column: a.column, after, before })
  }
  return filters
}

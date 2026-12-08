import type { TableDeclaration } from '@conexus/connectors'
import type { Bookmark, Pass } from './messages.ts'
import { monthAt, thisMonth } from './months.ts'

/**
 * How far back the saved point steps, for a row stamped before a pass and stored after it, and for
 * the difference between the clocks. Nekt's Sankhya connector reads the same 10 minutes again.
 */
export const CHANGE_MARGIN_MS = 10 * 60_000
const DAY_MS = 24 * 60 * 60_000

/** A day, or a day and hour with no zone: the forms a source table's change column is read in. */
const STAMP = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/

/** The ceiling less the margin, in its own form: a day stays a day, an hour stays without a zone. */
export function steppedBack(ceiling: string): string {
  if (!STAMP.test(ceiling)) return ceiling
  const at = Date.parse(ceiling.length === 10 ? ceiling : `${ceiling}Z`) - CHANGE_MARGIN_MS
  return new Date(at).toISOString().slice(0, ceiling.length)
}

/** A saved point past any zone's tomorrow hides every change before it. */
export function inFuture(point: string, now: number): boolean {
  return /^\d{4}-\d{2}-\d{2}/.test(point) && point > new Date(now + DAY_MS).toISOString()
}

/** A whole pass has no scope here: its ACTIVATE_VERSION replaces the table. */
function rereadOf({ whole, filters, version }: Pass): Pick<Bookmark, 'reread'> {
  const [from, ...rest] = filters.flatMap((each) =>
    each.kind === 'MONTHS' && each.from !== null ? [each.from] : [],
  )
  if (whole || from === undefined) return {}
  return { reread: { from, to: rest.at(-1) ?? from, version } }
}

/**
 * A pass that brought no row moves no point, since an empty answer is nothing new or a wrong one; a
 * whole one keeps none, so the next round reads the table again. The exception is an operation's
 * pass by change: its point is the task's clock, and a quiet source would expire it (HTTP 410). A
 * window saves the month its pass was planned in, not the one it ended in: the months between were
 * not in its plan.
 */
export function doneOf(
  { mode, source }: TableDeclaration,
  pass: Pass,
  before: Bookmark | undefined,
): Bookmark {
  if (mode.kind === 'FULL') return {}
  const reached = mode.kind === 'WINDOW' ? monthAt(thisMonth(pass.version)) : pass.point
  const silent = !pass.brought && (pass.whole || source.kind === 'TABLE')
  const earlier = pass.whole ? undefined : before?.replication_key_value
  const value = (silent ? null : reached) ?? earlier
  const reread = mode.kind === 'WINDOW' ? rereadOf(pass) : {}
  return value === undefined ? reread : { replication_key_value: value, ...reread }
}

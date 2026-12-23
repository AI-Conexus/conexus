import type {
  TableColumn,
  TableDeclaration,
  TableFilter,
  TablePageRead,
  TableReach,
  TableReadFailed,
} from '@conexus/connectors'
import { childFilters, startDateLimits, tableCeiling, tableMonths } from '@conexus/connectors'
import { absentOf, removedFrom } from './absent.ts'
import type { Bookmark, Pass, SingerMessage } from './messages.ts'
import { lineOf, recordLine, schemaOf } from './messages.ts'
import { cutAt, eachMonth, monthsToReread } from './months.ts'
import { CHANGE_MARGIN_MS, doneOf, inFuture, steppedBack } from './point.ts'
import {
  cursorLost,
  keptAfter,
  MARKER_REPEATED,
  orderLost,
  pointExpired,
  repeatsMarker,
  revisitsLink,
} from './stops.ts'
import type { Counting } from './totals.ts'
import { sourceCounts, systemRows } from './totals.ts'
import type { PassDeps } from './tries.ts'
import { pageOf, tried } from './tries.ts'
import { windowsOf } from './windows.ts'

export type RunTable = Readonly<{
  table: TableDeclaration
  columns: readonly TableColumn[]
  stream: string
  whole: boolean
}>

/** ISO dates and instants order as text, so the latest is the last after a sort. */
function latest(values: readonly (string | null | undefined)[]): string | undefined {
  return values
    .filter((value) => value != null)
    .sort()
    .at(-1)
}

type Plan = Readonly<
  { filters: readonly TableFilter[]; point: string | null; whole: boolean } | TableReadFailed
>

/** How many parents the pass reads again: a count only (security S41). */
function logParents(deps: PassDeps, table: string, filters: readonly TableFilter[]): void {
  const parents = filters.reduce(
    (sum, filter) => sum + (filter.kind === 'KEYS' ? filter.values.length : 0),
    0,
  )
  if (parents > 0) deps.log(JSON.stringify({ event: 'CHILD_REREAD', table, parents }))
}

async function planOf(
  reach: TableReach,
  run: RunTable,
  a: Readonly<{ bookmark: Bookmark | undefined; date: string | null; deps: PassDeps }>,
): Promise<Plan> {
  const { mode } = run.table
  const { date } = a
  const saved = run.whole ? undefined : a.bookmark?.replication_key_value
  const spoiled = mode.kind === 'CHANGED' && saved !== undefined && inFuture(saved, a.deps.now())
  const point = spoiled ? undefined : saved
  const whole = point === undefined
  if (mode.kind === 'FULL') return { filters: [{ kind: 'ALL' }], point: null, whole: true }
  if (mode.kind === 'CHANGED') {
    const since = latest([point, date])
    const filters: TableFilter[] = [
      since === undefined ? { kind: 'ALL' } : { kind: 'SINCE', column: mode.column, after: since },
    ]
    // An operation has no ceiling to ask and no promise of order, so the pass saves the end of the
    // window it asks (Airbyte's `DatetimeBasedCursor`): what changes while it reads comes again.
    const { source } = run.table
    if (source.kind === 'OPERATION') {
      const end = a.deps.now() - CHANGE_MARGIN_MS
      const point = new Date(end).toISOString()
      const window = reach.connector.operations.find(({ id }) => id === source.operation)?.list
        ?.window
      if (!whole || window === undefined) return { filters, point, whole }
      return { filters: windowsOf({ column: mode.column, window, start: date, end }), point, whole }
    }
    const ceiling = await tried(
      () => tableCeiling({ ...reach, table: run.table, columns: run.columns }),
      a.deps,
      run.stream,
    )
    if (ceiling.kind !== 'CEILING') return ceiling
    const reached = ceiling.value === null ? null : steppedBack(ceiling.value)
    // A whole pass brings every row of every parent by itself.
    if (whole || since === undefined || run.table.childOf === undefined)
      return { filters, point: reached, whole }
    const child = await tried(
      () => childFilters({ ...reach, table: run.table, since, limited: date }),
      a.deps,
      run.stream,
    )
    if (child.kind !== 'FILTERS') return child
    logParents(a.deps, run.stream, child.filters)
    // The child's filters are part of the pass, so a stopped round resumes them and the point waits.
    return { filters: [...filters, ...child.filters], point: reached, whole }
  }
  const { column } = mode
  const start = date?.slice(0, 7) ?? null
  function parts(months: ReturnType<typeof cutAt>): Plan {
    const filters = months.map((part) => ({ kind: 'MONTHS' as const, column, ...part }))
    return { filters, point: null, whole }
  }
  if (point !== undefined) {
    const months = monthsToReread(a.deps.now(), point, mode.reread)
    return parts(eachMonth(months.filter((month) => start === null || month >= start)))
  }
  const listed = await tried(() => tableMonths({ ...reach, table: run.table }), a.deps, run.stream)
  return listed.kind === 'MONTHS' ? parts(cutAt(listed.months, start)) : listed
}

function advanced(
  pass: Pass,
  page: Extract<TablePageRead, { kind: 'PAGE' }>,
): Readonly<{ pass: Pass; done: boolean }> {
  // A child's rows are not the table's own answer by change, so they do not let the point move.
  const own = pass.filters[pass.at]?.kind !== 'KEYS' && page.rows.length > 0
  const read = { ...pass, brought: pass.brought || own }
  if (page.next !== null) return { pass: { ...read, after: page.next }, done: false }
  if (read.at + 1 < read.filters.length)
    return { pass: { ...read, at: read.at + 1, after: null }, done: false }
  return { pass: read, done: true }
}

function countingOf(
  reach: TableReach,
  { table, columns, stream }: RunTable,
  deps: PassDeps,
): Counting {
  return { reach, table, columns, retried: (read) => tried(read, deps, stream) }
}

/**
 * A pass from its start: what to ask, the point its end saves, and the version of its rows. A whole
 * one counts the system's rows, except a table every round reads whole, which counts only when the
 * Hub asks it whole.
 */
async function newPass(
  reach: TableReach,
  run: RunTable,
  a: Readonly<{ bookmark: Bookmark | undefined; date: string | null; deps: PassDeps }>,
): Promise<Pass | TableReadFailed> {
  const plan = await planOf(reach, run, a)
  if ('code' in plan) return plan
  const counts = plan.whole && (run.table.mode.kind !== 'FULL' || run.whole)
  const counted = counts
    ? await systemRows(countingOf(reach, run, a.deps), plan.filters)
    : undefined
  return {
    ...(counted === undefined ? {} : { counted }),
    version: a.deps.now(),
    filters: [...plan.filters],
    at: 0,
    after: null,
    point: plan.point,
    whole: plan.whole,
    brought: false,
    plannedSince: a.date,
  }
}

/** Writes a page's records; on a removal list, each with whether the source still has its key. */
async function writeRows(
  reach: TableReach,
  run: RunTable,
  rows: Extract<TablePageRead, { kind: 'PAGE' }>['rows'],
  a: Readonly<{ version: number; deps: PassDeps }>,
): Promise<TableReadFailed | null> {
  const asking = await absentOf(reach, run, rows, a.deps)
  if (asking.kind !== 'ASKED') return asking
  for (const [at, row] of rows.entries()) {
    const absent = asking.absent[at]
    await a.deps.write(
      recordLine({
        stream: run.stream,
        columns: run.columns,
        row,
        version: a.version,
        ...(absent === undefined ? {} : { absent }),
      }),
    )
  }
  return null
}

/** A pass saved by an earlier round, less the failed call its place kept: that try and its wait belong to the round that made them. */
function freshOf(pass: Pass | undefined): Pass | undefined {
  if (pass?.after?.kind !== 'DETAIL' || pass.after.failed === null) return pass
  return { ...pass, after: { ...pass.after, failed: null } }
}

/** A skipped key leaves a line: its status only, never the key (security S40). */
function logSkipped(
  deps: PassDeps,
  table: string,
  skipped: readonly Readonly<{ status: number | null }>[] = [],
): void {
  for (const { status } of skipped)
    deps.log(JSON.stringify({ event: 'KEY_SKIPPED', table, status }))
}

function wouldDropUnreadRows(pass: Pass, date: string | null): boolean {
  return pass.whole && pass.plannedSince !== null && (date === null || date < pass.plannedSince)
}

export async function readTable(
  reach: TableReach,
  run: RunTable,
  a: Readonly<{
    bookmarks: Record<string, Bookmark>
    startDate: string | null
    deps: PassDeps
  }>,
): Promise<TableReadFailed | null> {
  const { deps, bookmarks } = a
  const before = bookmarks[run.stream]
  function emit(message: SingerMessage) {
    return deps.write(lineOf(message))
  }
  await emit({
    type: 'SCHEMA',
    stream: run.stream,
    schema: schemaOf(run.columns, removedFrom(reach, run.table) !== undefined),
    key_properties: run.table.key.map((name) => name.toLowerCase()),
  })
  const date = startDateLimits(run.table.mode) ? a.startDate : null
  const saved = freshOf(run.whole ? undefined : before?.pass)
  const outdated = saved !== undefined && wouldDropUnreadRows(saved, date)
  const asked = { bookmark: before, date, deps }
  const started =
    (outdated ? undefined : saved) ??
    (await newPass(reach, outdated ? { ...run, whole: true } : run, asked))
  if ('code' in started) return started
  let pass = started
  async function stopped(current: Pass, failed: TableReadFailed) {
    if (!cursorLost(failed, current.after) && !orderLost(failed)) return failed
    bookmarks[run.stream] = keptAfter(before, current, failed)
    await emit({ type: 'STATE', value: { bookmarks } })
    return failed
  }
  let done = pass.filters.length === 0
  const walked = new Set<string>()
  while (!done) {
    const current: Pass = pass
    const filter = current.filters[current.at] ?? { kind: 'ALL' }
    const { page, ceiling } = await pageOf(
      {
        ...reach,
        table: run.table,
        columns: run.columns,
        filter,
        after: current.after,
        ...(current.ceiling === undefined ? {} : { ceiling: current.ceiling }),
      },
      run.stream,
      deps,
    )
    if (page.kind !== 'PAGE') {
      if (!pointExpired(page, current)) return stopped(current, page)
      const again = await newPass(reach, { ...run, whole: true }, asked)
      if ('code' in again) return again
      pass = again
      continue
    }
    if (repeatsMarker(page, current.after) || revisitsLink(page, walked))
      return stopped(current, MARKER_REPEATED)
    logSkipped(deps, run.stream, page.skipped)
    const unwritten = await writeRows(reach, run, page.rows, { version: current.version, deps })
    if (unwritten !== null) return unwritten
    const cut = ceiling === undefined ? current : { ...current, ceiling }
    ;({ pass, done } = advanced(cut, page))
    if (!done) {
      bookmarks[run.stream] = { ...before, pass }
      await emit({ type: 'STATE', value: { bookmarks } })
    }
  }
  const source = await sourceCounts(countingOf(reach, run, deps), pass)
  if (pass.whole)
    await emit({ type: 'ACTIVATE_VERSION', stream: run.stream, version: pass.version })
  bookmarks[run.stream] = { ...doneOf(run.table, pass, before), ...source }
  await emit({ type: 'STATE', value: { bookmarks } })
  return null
}

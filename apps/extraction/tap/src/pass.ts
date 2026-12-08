import type {
  PageAsk,
  TableColumn,
  TableDeclaration,
  TableFilter,
  TablePageRead,
  TableReach,
  TableReadFailed,
} from '@conexus/connectors'
import { readTablePage, startDateLimits, tableCeiling, tableMonths } from '@conexus/connectors'
import type { Bookmark, Pass, SingerMessage } from './messages.ts'
import { lineOf, recordLine, schemaOf } from './messages.ts'
import { cutAt, eachMonth, monthsToReread } from './months.ts'
import { CHANGE_MARGIN_MS, doneOf, inFuture, steppedBack } from './point.ts'
import { cursorLost, MARKER_REPEATED, orderLost, pointExpired, repeatsMarker } from './stops.ts'
import type { Counting } from './totals.ts'
import { sourceCounts, systemRows } from './totals.ts'

export type PassDeps = Readonly<{
  now: () => number
  sleep: (ms: number) => Promise<void>
  random: () => number
  write: (line: string) => Promise<void>
  log: (line: string) => void
}>

export type RunTable = Readonly<{
  table: TableDeclaration
  columns: readonly TableColumn[]
  stream: string
  whole: boolean
}>

/** The tries of one page, as singer-sdk's `RESTStream` (`backoff_max_tries`, 5). */
const TRIES = 5

/** The wait before try `n + 1`: `backoff.expo(factor=2)` with singer-sdk's `random_jitter`, or the provider's own wait. */
function waitMs(failed: TableReadFailed, tried: number, random: () => number): number {
  return failed.waitMs ?? Math.round((2 * 2 ** (tried - 1) + random()) * 1000)
}

/** A call the pass repeats without cutting rows: the sign-in, the discovery, the ceiling and the months, each up to `TRIES`, and each try leaves its line. `table` is empty when no table asks. */
export async function tried<T extends Readonly<{ kind: string }>>(
  read: () => Promise<T | TableReadFailed>,
  deps: PassDeps,
  table: string,
): Promise<T | TableReadFailed> {
  for (let count = 1; ; count++) {
    const started = deps.now()
    const done = await read()
    if (done.kind !== 'FAILED' || !('code' in done)) return done
    if (done.code !== 'COPY_SOURCE_UNREACHABLE') return done
    const last = count === TRIES
    const wait = last ? null : waitMs(done, count, deps.random)
    logTry(deps, {
      event: last ? 'QUERY_FAILED' : 'QUERY_RETRIED',
      table,
      filter: null,
      attempt: count,
      failed: done,
      nextRows: null,
      waitMs: wait,
      elapsedMs: deps.now() - started,
    })
    if (wait === null) return done
    await deps.sleep(wait)
  }
}

/**
 * One diagnostic line of a failed try: scalars only, never the body (security S41). `rows` is what
 * the page asked and `nextRows` what the next try asks, so a cut reads off the line.
 */
function logTry(
  deps: PassDeps,
  a: Readonly<{
    event: 'PAGE_REDUCED' | 'PAGE_RETRIED' | 'PAGE_FAILED' | 'QUERY_RETRIED' | 'QUERY_FAILED'
    table: string
    filter: TableFilter['kind'] | null
    attempt: number
    failed: TableReadFailed
    nextRows: number | null
    waitMs: number | null
    elapsedMs: number
  }>,
): void {
  const { failed } = a
  deps.log(
    JSON.stringify({
      event: a.event,
      table: a.table,
      filter: a.filter,
      rows: failed.rows,
      nextRows: a.nextRows,
      attempt: a.attempt,
      waitMs: a.waitMs,
      elapsedMs: a.elapsedMs,
      status: failed.system?.status ?? null,
      code: failed.code,
      systemCode: failed.system?.code ?? null,
      bodyBytes: failed.bodyBytes,
    }),
  )
}

/**
 * One page, asked until it reads or its tries end. A 5xx or an ended deadline asks half the rows at
 * the same point, since the identical ask only fails again (Airbyte `source-github`, `AGENTS.md`
 * 618-622), and the cut is the pass's ceiling to its end. At one row, when the failure is a 429 or a
 * dead network, or when a cut would not lower the ceiling because the reader ignored it, the ask
 * repeats after the wait `tried` takes, up to `TRIES`: a reader that ignores the ceiling fails the
 * table instead of hanging the pass.
 */
async function pageOf(
  ask: PageAsk,
  table: string,
  deps: PassDeps,
): Promise<Readonly<{ page: TablePageRead; ceiling: number | undefined }>> {
  let { ceiling } = ask
  for (let tries = 1; ; tries++) {
    const started = deps.now()
    const page = await readTablePage({ ...ask, ...(ceiling === undefined ? {} : { ceiling }) })
    if (page.kind !== 'FAILED' || page.code !== 'COPY_SOURCE_UNREACHABLE') return { page, ceiling }
    const half = page.smaller && page.rows !== null ? Math.floor(page.rows / 2) : 0
    const cut = half >= 1 && half < (ceiling ?? Infinity) ? half : null
    const last = cut === null && tries === TRIES
    const wait = last ? null : waitMs(page, cut === null ? tries : 1, deps.random)
    const event = last ? 'PAGE_FAILED' : cut === null ? 'PAGE_RETRIED' : 'PAGE_REDUCED'
    logTry(deps, {
      event,
      table,
      filter: ask.filter.kind,
      attempt: tries,
      failed: page,
      nextRows: last ? null : (cut ?? page.rows),
      waitMs: wait,
      elapsedMs: deps.now() - started,
    })
    if (wait === null) return { page, ceiling }
    await deps.sleep(wait)
    if (cut !== null) {
      ceiling = cut
      tries = 0
    }
  }
}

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
    if (run.table.source.kind === 'OPERATION') {
      const point = new Date(a.deps.now() - CHANGE_MARGIN_MS).toISOString()
      return { filters, point, whole }
    }
    const ceiling = await tried(
      () => tableCeiling({ ...reach, table: run.table, columns: run.columns }),
      a.deps,
      run.stream,
    )
    if (ceiling.kind !== 'CEILING') return ceiling
    return { filters, point: ceiling.value === null ? null : steppedBack(ceiling.value), whole }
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
  const read = { ...pass, brought: pass.brought || page.rows.length > 0 }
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
  const key = run.table.key.map((name) => name.toLowerCase())
  await emit({
    type: 'SCHEMA',
    stream: run.stream,
    schema: schemaOf(run.columns),
    key_properties: key,
  })
  const date = startDateLimits(run.table.mode) ? a.startDate : null
  const saved = run.whole ? undefined : before?.pass
  const outdated = saved !== undefined && wouldDropUnreadRows(saved, date)
  const asked = { bookmark: before, date, deps }
  const started =
    (outdated ? undefined : saved) ??
    (await newPass(reach, outdated ? { ...run, whole: true } : run, asked))
  if ('code' in started) return started
  let pass = started
  async function stopped(after: Pass['after'], failed: TableReadFailed) {
    if (!cursorLost(failed, after) && !orderLost(failed)) return failed
    const { pass: _, ...kept } = before ?? {}
    bookmarks[run.stream] = orderLost(failed) ? {} : kept
    await emit({ type: 'STATE', value: { bookmarks } })
    return failed
  }
  let done = pass.filters.length === 0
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
      if (!pointExpired(page, current)) return stopped(current.after, page)
      const again = await newPass(reach, { ...run, whole: true }, asked)
      if ('code' in again) return again
      pass = again
      continue
    }
    if (repeatsMarker(page, current.after)) return stopped(current.after, MARKER_REPEATED)
    for (const row of page.rows)
      await deps.write(
        recordLine({ stream: run.stream, columns: run.columns, row, version: current.version }),
      )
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

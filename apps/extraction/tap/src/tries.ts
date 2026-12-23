// How a call to the source is tried again, and what each failed try logs.
import type { PageAsk, TableFilter, TablePageRead, TableReadFailed } from '@conexus/connectors'
import { keepsWait, readTablePage } from '@conexus/connectors'

export type PassDeps = Readonly<{
  now: () => number
  sleep: (ms: number) => Promise<void>
  random: () => number
  write: (line: string) => Promise<void>
  log: (line: string) => void
}>

/** The tries of one page, as singer-sdk's `RESTStream` (`backoff_max_tries`, 5). */
const TRIES = 5

/** The wait before try `n + 1`: `backoff.expo(factor=2)` with singer-sdk's `random_jitter`, or the provider's own wait. */
function waitMs(failed: TableReadFailed, tried: number, random: () => number): number {
  return failed.waitMs ?? Math.round((2 * 2 ** (tried - 1) + random()) * 1000)
}

/** A wait the provider asked for that no caller keeps: the table stops, untried again (Airbyte stops the stream). */
function tooLong(failed: TableReadFailed): boolean {
  return failed.waitMs !== null && !keepsWait(failed.waitMs)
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
    const last = count === TRIES || tooLong(done)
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
 * A page that ended at a failed detail call keeps that call, the first try of its key: logged and
 * waited as one, so the next ask is try 2. A failure the tries never repeat, a refusal or a wait no
 * caller keeps, stops the table here without asking again.
 */
async function priorTry(
  ask: PageAsk,
  table: string,
  deps: PassDeps,
): Promise<TableReadFailed | null> {
  const prior = ask.after?.kind === 'DETAIL' ? ask.after.failed : null
  if (prior === null) return null
  const failed: TableReadFailed = {
    kind: 'FAILED',
    ...prior,
    smaller: false,
    rows: null,
    bodyBytes: null,
  }
  const last = failed.code !== 'COPY_SOURCE_UNREACHABLE' || tooLong(failed)
  const wait = last ? null : waitMs(failed, 1, deps.random)
  logTry(deps, {
    event: last ? 'PAGE_FAILED' : 'PAGE_RETRIED',
    table,
    filter: ask.filter.kind,
    attempt: 1,
    failed,
    nextRows: null,
    waitMs: wait,
    elapsedMs: 0,
  })
  if (wait === null) return failed
  await deps.sleep(wait)
  return null
}

/**
 * One page, asked until it reads or its tries end. A 5xx or an ended deadline asks half the rows at
 * the same point, since the identical ask only fails again (Airbyte `source-github`, `AGENTS.md`
 * 618-622), and the cut is the pass's ceiling to its end. At one row, when the failure is a 429 or a
 * dead network, or when a cut would not lower the ceiling because the reader ignored it, the ask
 * repeats after the wait `tried` takes, up to `TRIES`: a reader that ignores the ceiling fails the
 * table instead of hanging the pass.
 */
export async function pageOf(
  ask: PageAsk,
  table: string,
  deps: PassDeps,
): Promise<Readonly<{ page: TablePageRead; ceiling: number | undefined }>> {
  let { ceiling } = ask
  const prior = await priorTry(ask, table, deps)
  if (prior !== null) return { page: prior, ceiling }
  const after = ask.after?.kind === 'DETAIL' ? ask.after.failed : null
  for (let tries = after === null ? 1 : 2; ; tries++) {
    const started = deps.now()
    const page = await readTablePage({ ...ask, ...(ceiling === undefined ? {} : { ceiling }) })
    if (page.kind !== 'FAILED' || page.code !== 'COPY_SOURCE_UNREACHABLE') return { page, ceiling }
    const half = page.smaller && page.rows !== null ? Math.floor(page.rows / 2) : 0
    const cut = half >= 1 && half < (ceiling ?? Infinity) ? half : null
    const last = (cut === null && tries === TRIES) || tooLong(page)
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

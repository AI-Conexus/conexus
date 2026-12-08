import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import { ConnectionId as ConnectionIdSchema } from '@conexus/hub-api'
import { and, eq, gt, isNotNull, isNull, or, sql } from 'drizzle-orm'
import type { CompanyScope, Database, Writer } from '../../platform/database.ts'
import { databaseFailure } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { logFailure } from '../../platform/failure.ts'
import { companyScope } from './lake-close.ts'
import type { LakeRuns } from './lake-run.ts'
import { lakeCopy } from './tables.ts'

export const COPY_TIMEZONE = 'America/Sao_Paulo'

const AT_A_TIME = 10
const RETRY_MS = 60_000
const NOW = sql`statement_timestamp()`

/**
 * The copy's first due time after now, by the database's clock: whole intervals from the minute the
 * copy was born in São Paulo, so 10:07 at 15 minutes is :07, :22, :37 and :52; null under MANUAL.
 */
export const NEXT_DUE = sql`case when ${lakeCopy.interval} <> 'MANUAL' then (
  date_bin(${lakeCopy.interval}::interval, ${NOW} at time zone ${COPY_TIMEZONE},
    date_trunc('minute', ${lakeCopy.createdAt} at time zone ${COPY_TIMEZONE}))
  + ${lakeCopy.interval}::interval) at time zone ${COPY_TIMEZONE} end`

/**
 * The first Sunday after now at 03 and the minute the copy was born, in São Paulo, so companies do
 * not all start together; null under OFF or MANUAL. 2026-01-04 was a Sunday.
 */
export const NEXT_FULL = sql`case when ${lakeCopy.fullRead} = 'WEEKLY' and ${lakeCopy.interval} <> 'MANUAL' then (
  date_bin('7 days', ${NOW} at time zone ${COPY_TIMEZONE},
    timestamp '2026-01-04 03:00' + make_interval(mins =>
      extract(minute from ${lakeCopy.createdAt} at time zone ${COPY_TIMEZONE})::int))
  + interval '7 days') at time zone ${COPY_TIMEZONE} end`

/** The earlier of the two times; `least` passes over a null. */
const DUE = sql`least(${lakeCopy.nextDueAt}, ${lakeCopy.fullDueAt})`
const IS_DUE = sql`${DUE} <= ${NOW}`
const WHOLE_DUE = sql`coalesce(${lakeCopy.fullDueAt} <= ${NOW}, false)`

/** Ten at a time, and none of a ten is left running when one of them fails. */
async function inTens<T, R>(all: readonly T[], work: (one: T) => Promise<R>): Promise<R[]> {
  const done: R[] = []
  for (let from = 0; from < all.length; from += AT_A_TIME) {
    for (const one of await Promise.allSettled(all.slice(from, from + AT_A_TIME).map(work))) {
      if (one.status === 'rejected') throw one.reason
      done.push(one.value)
    }
  }
  return done
}

type Copy = Readonly<{
  at: CompanyScope
  connection: ConnectionId
  wait: number
  /** Its whole read is due. */
  whole: boolean
}>
type Deps = Readonly<{
  database: Database
  companies: () => Promise<readonly CompanyId[]>
  start: LakeRuns['iniciarRodada']
  log: FailureLog
}>

/**
 * At the Hub's start: the next time of a copy that has none, or one an older Hub left behind when
 * it changed the interval. A time that passed stays, and gives its late round. A saved whole read
 * stays as it is, since it may be late or waiting for another try; one is only given or taken away.
 */
async function fill(deps: Deps, companyId: CompanyId): Promise<void> {
  const ahead = or(isNull(lakeCopy.nextDueAt), gt(lakeCopy.nextDueAt, NOW))
  await deps.database.command(companyScope(companyId), async (tx) => {
    await tx
      .update(lakeCopy)
      .set({ nextDueAt: NEXT_DUE })
      .where(
        and(
          or(eq(lakeCopy.interval, 'MANUAL'), ahead),
          sql`${lakeCopy.nextDueAt} is distinct from ${NEXT_DUE}`,
        ),
      )
    await tx
      .update(lakeCopy)
      .set({ fullDueAt: NEXT_FULL })
      .where(sql`(${lakeCopy.fullDueAt} is null) <> (${NEXT_FULL} is null)`)
  })
}

/** The company's scheduled copies, each with the milliseconds left by the database's clock. */
async function copiesOf(deps: Deps, companyId: CompanyId): Promise<Copy[]> {
  const at = companyScope(companyId)
  const rows = await deps.database.read(at, (tx) =>
    tx
      .select({
        connection: lakeCopy.connectionId,
        wait: sql`extract(epoch from ${DUE} - ${NOW}) * 1000`.mapWith(Number),
        whole: sql<boolean>`${WHOLE_DUE}`,
      })
      .from(lakeCopy)
      .where(isNotNull(DUE)),
  )
  return rows.map((row) => ({ ...row, at, connection: ConnectionIdSchema.parse(row.connection) }))
}

/**
 * Opens the due copy's round in the transaction that moves its times; another Hub's claim ends it,
 * and so does a whole read that came due since the copy was read, which the next lap serves. A whole
 * read that was due waits for the next regular time, until a start clears the saved places
 * (`lake-run.ts`).
 */
async function fire(deps: Deps, { at, connection, whole }: Copy): Promise<void> {
  let taken = false
  const claim: Writer = (work) =>
    deps.database.command(at, async (tx) => {
      const moved = await tx
        .update(lakeCopy)
        .set({
          nextDueAt: NEXT_DUE,
          fullDueAt: sql`case when ${WHOLE_DUE} then ${NEXT_DUE} else ${lakeCopy.fullDueAt} end`,
        })
        .where(and(eq(lakeCopy.connectionId, connection), IS_DUE, sql`${WHOLE_DUE} = ${whole}`))
        .returning({ connection: lakeCopy.connectionId })
      taken = moved.length === 0
      if (taken) throw new Error('the due time is taken')
      return work(tx)
    })
  try {
    const answer = await deps.start(at, connection, 'CLOCK', { whole }, claim)
    if (answer.kind === 'QUEUED') return
  } catch (error) {
    if (taken) return
    const failure = databaseFailure(error)
    if (failure.code === 'DATABASE_UNAVAILABLE') throw failure
    logFailure(deps.log, failure, { companyId: at.companyId, connectionId: connection })
  }
  // A round already open, or a failure another try does not mend: this hour passes without one.
  await claim(async () => undefined).catch((error: unknown) => {
    if (!taken) throw error
  })
}

/**
 * The copies' clock (data D27): each copy's next due time is in its own row, and the Hub sleeps on
 * one timer until the earliest. A due copy's time moves to the next in the transaction that opens
 * its round, so of two Hubs one serves it and a Hub that dies there leaves it due. A time missed
 * while the Hub or the database was out gives one late round. Another Hub's saved copy wakes no
 * timer here, and a Hub that is still starting a round is not protected from another's sweep: a
 * second Hub needs both first (decision 0058).
 */
export function createLakeClock(deps: Deps) {
  let timer: NodeJS.Timeout | undefined
  let started = false
  let lap = Promise.resolve()

  /** Starts what is due until nothing is, and answers how long until the next, if any. */
  async function turn(): Promise<number | undefined> {
    while (started) {
      const copies = (await inTens(await deps.companies(), (id) => copiesOf(deps, id))).flat()
      const due = copies.filter((copy) => copy.wait <= 0)
      if (due.length === 0)
        return copies.length === 0 ? undefined : Math.ceil(Math.min(...copies.map((c) => c.wait)))
      await inTens(due, (copy) => fire(deps, copy))
    }
    return undefined
  }

  /** Reads the copies again, as after a save; resolves when what was due is started. */
  function wake(): Promise<void> {
    lap = lap.then(async () => {
      clearTimeout(timer)
      const wait = await turn().catch((error: unknown) => {
        logFailure(deps.log, databaseFailure(error))
        return RETRY_MS
      })
      if (wait !== undefined) timer = setTimeout(wake, wait).unref()
    })
    return lap
  }

  return Object.freeze({
    async start(): Promise<void> {
      await inTens(await deps.companies(), (id) => fill(deps, id))
      started = true
      void wake()
    },
    wake,
    /** Begins no new pass, and waits for the one in hand. */
    stop(): Promise<void> {
      started = false
      clearTimeout(timer)
      return lap
    },
  })
}

export type LakeClock = ReturnType<typeof createLakeClock>

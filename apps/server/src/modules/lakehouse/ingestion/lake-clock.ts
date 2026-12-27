import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { ConnectionId as ConnectionIdSchema } from '@conexus/contracts'
import { and, eq, gt, isNotNull, isNull, not, or, sql } from 'drizzle-orm'
import type { CompanyScope, Database, Writer } from '../../../infra/database/database.ts'
import { databaseFailure } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { logFailure } from '../../../infra/failure.ts'
import { inTrace, outsideRequest } from '../../../infra/tracing/trace.ts'
import type { CopySource } from '../../connectors/index.ts'
import { companyScope } from './lake-close.ts'
import { NEXT_DUE, NEXT_FULL, NOW } from './lake-due.ts'
import { fillLists } from './lake-lists.ts'
import { dropRetry } from './lake-retry.ts'
import type { LakeRuns } from './lake-run.ts'
import { lakeCopy } from './schema.ts'

const AT_A_TIME = 10
const RETRY_MS = 60_000

/** The earliest of the three times; `least` passes over a null. */
const DUE = sql`least(${lakeCopy.nextDueAt}, ${lakeCopy.fullDueAt}, ${lakeCopy.retryDueAt})`
const IS_DUE = sql`${DUE} <= ${NOW}`
const WHOLE_DUE = sql`coalesce(${lakeCopy.fullDueAt} <= ${NOW}, false)`
/** Such a round reads no other table, so the copy's times wait for it to close. */
// Spelled out: drizzle leaves a one-table select's columns bare, which the subquery would take as its own.
const NEW_TABLES_ROUND_OPEN = sql<boolean>`exists (
  select from copies.lake_run r
  where r.connection_id = copies.lake_copy.connection_id
    and r.ended_at is null and r.only_tables is not null)`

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
  /** A round of new tables alone is open. */
  held: boolean
}>
type Deps = Readonly<{
  database: Database
  companies: () => Promise<readonly CompanyId[]>
  start: LakeRuns['iniciarRodada']
  source: CopySource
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
        held: NEW_TABLES_ROUND_OPEN,
      })
      .from(lakeCopy)
      .where(isNotNull(DUE)),
  )
  return rows.map((row) => ({ ...row, at, connection: ConnectionIdSchema.parse(row.connection) }))
}

/**
 * Opens the due copy's round in the transaction that moves its times; another Hub's claim ends it,
 * and so does a whole read that came due since the copy was read, which the next lap serves. A round of
 * new tables alone ends it too, after the start swept a lost one. A whole read that was due waits for the next regular time, until a start clears the saved places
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
        .where(
          and(
            eq(lakeCopy.connectionId, connection),
            IS_DUE,
            sql`${WHOLE_DUE} = ${whole}`,
            not(NEW_TABLES_ROUND_OPEN),
          ),
        )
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
  await claim((tx) => dropRetry(tx, connection)).catch((error: unknown) => {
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
    const tried = new Set<ConnectionId>()
    while (started) {
      const copies = (await inTens(await deps.companies(), (id) => copiesOf(deps, id))).flat()
      // A held copy stays due: one try a turn, then another after `RETRY_MS`.
      const due = copies.filter(
        (copy) => copy.wait <= 0 && !(copy.held && tried.has(copy.connection)),
      )
      if (due.length === 0) {
        const waits = copies.map((copy) => (copy.wait > 0 ? copy.wait : RETRY_MS))
        return waits.length === 0 ? undefined : Math.ceil(Math.min(...waits))
      }
      for (const copy of due) tried.add(copy.connection)
      await inTens(due, (copy) => inTrace(null, 'copy.clock', () => fire(deps, copy)))
    }
    return undefined
  }

  /** Reads the copies again, as after a save; resolves when what was due is started. */
  function wake(): Promise<void> {
    // A save wakes the clock from a request; its passes and its timer belong to no request.
    lap = outsideRequest(() =>
      lap.then(async () => {
        clearTimeout(timer)
        const wait = await turn().catch((error: unknown) => {
          logFailure(deps.log, databaseFailure(error))
          return RETRY_MS
        })
        if (wait !== undefined) timer = setTimeout(wake, wait).unref()
      }),
    )
    return lap
  }

  return Object.freeze({
    async start(): Promise<void> {
      await inTens(await deps.companies(), (id) => fillLists(deps, id))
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

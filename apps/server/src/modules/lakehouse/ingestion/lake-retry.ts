import type { LakeRunFailureCode, LakeRunId } from '@conexus/contracts'
import { ConnectionId, LAKE_ATTEMPTS, LAKE_RETRIED_CODES } from '@conexus/contracts'
import { and, desc, eq, isNotNull, isNull, ne, sql } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../../infra/database/database.ts'
import { NEXT_FULL, NOW } from './lake-due.ts'
import { lakeCopy, lakeRun } from './schema.ts'

// A failed round comes back as a new round, never as the same one: its rows are applied by its start
// order, once, so a second write under the same order is dropped (`apps/extraction`, `update.py`).

/** Founder, 2026-12-08: the second try 3 minutes after the first failure, the third 9 after the second. */
const FIRST_WAIT_SECONDS = 180
const WAIT_BASE = 3

const RETRIED: ReadonlySet<LakeRunFailureCode> = new Set(LAKE_RETRIED_CODES)

type End = Readonly<
  { kind: 'ERROR'; code: LakeRunFailureCode } | { kind: 'COMPLETE' | 'INTERRUPTED' }
>

function mayPass(end: End): boolean {
  return end.kind === 'ERROR' && RETRIED.has(end.code)
}

/**
 * The errors that leave the lake holding what the round read: a failed delivery to the apps, a
 * table kept for coming back empty, a table whose column changed type while the others went on.
 */
const LAKE_TAKEN: ReadonlySet<LakeRunFailureCode> = new Set([
  'COPY_PUBLISH_FAILED',
  'COPY_SOURCE_EMPTIED',
  'COPY_COLUMN_TYPE_CHANGED',
])

/** The round's end opens the treatment: the lake holds what it read. */
export function lakeUpToDate(end: End): boolean {
  return end.kind === 'COMPLETE' || (end.kind === 'ERROR' && LAKE_TAKEN.has(end.code))
}

/** The connection's last closed round that promised a try: the one whose try is pending. */
function promisedOf(tx: ReadTx, connection: ConnectionId) {
  return tx
    .select({ id: lakeRun.id, attempt: lakeRun.attempt, whole: lakeRun.whole })
    .from(lakeRun)
    .where(
      and(
        eq(lakeRun.connectionId, connection),
        isNotNull(lakeRun.endedAt),
        isNotNull(lakeRun.retryAt),
      ),
    )
    .orderBy(desc(lakeRun.endedAt))
    .limit(1)
}

/**
 * The copy's row, locked before any of its rounds' rows by every writer of a retry, as the clock's
 * claim already takes them, so none waits on another in a circle.
 */
async function lockCopy(tx: CommandTx, connection: ConnectionId) {
  const [copy] = await tx
    .select({
      pending: sql<boolean>`${lakeCopy.retryDueAt} is not null`,
      due: sql<boolean>`coalesce(${lakeCopy.retryDueAt} <= ${NOW}, false)`,
      wholeOwed: sql<boolean>`${lakeCopy.fullDueAt} is distinct from ${NEXT_FULL}`,
    })
    .from(lakeCopy)
    .where(eq(lakeCopy.connectionId, connection))
    .for('no key update')
  return copy
}

/** Taken by a close before it locks its round, when its end may set a try. */
export async function lockForRetry(tx: CommandTx, run: LakeRunId, end: End): Promise<void> {
  if (!mayPass(end)) return
  const [open] = await tx
    .select({ connectionId: lakeRun.connectionId })
    .from(lakeRun)
    .where(and(eq(lakeRun.id, run), isNull(lakeRun.endedAt)))
  if (open !== undefined) await lockCopy(tx, ConnectionId.parse(open.connectionId))
}

/**
 * The next try of a round that failed, for the close that won it, after `lockForRetry`. None for a
 * round a person stopped or that may not be tried, past the last try, or under MANUAL.
 */
export async function setRetry(
  tx: CommandTx,
  round: Readonly<{
    connection: ConnectionId
    run: LakeRunId
    attempt: number
    retryable: boolean
    stoppedBy: unknown
  }>,
  end: End,
): Promise<boolean> {
  if (round.stoppedBy !== null || !round.retryable || !mayPass(end)) return false
  if (round.attempt >= LAKE_ATTEMPTS) return false
  const wait = FIRST_WAIT_SECONDS * WAIT_BASE ** (round.attempt - 1)
  const [set] = await tx
    .update(lakeCopy)
    .set({ retryDueAt: sql`${NOW} + make_interval(secs => ${wait})` })
    .where(and(eq(lakeCopy.connectionId, round.connection), ne(lakeCopy.interval, 'MANUAL')))
    .returning({ connection: lakeCopy.connectionId })
  if (set === undefined) return false
  // Copied inside the database: a JavaScript date drops the microseconds.
  const at = tx
    .select({ at: lakeCopy.retryDueAt })
    .from(lakeCopy)
    .where(eq(lakeCopy.connectionId, round.connection))
  await tx
    .update(lakeRun)
    .set({ retryAt: sql`(${at})` })
    .where(eq(lakeRun.id, round.run))
  return true
}

async function clearDue(tx: CommandTx, connection: ConnectionId) {
  await tx.update(lakeCopy).set({ retryDueAt: null }).where(eq(lakeCopy.connectionId, connection))
}

/** The pending try will not run: the copy forgets it, and the failed round no longer promises it. */
export async function dropRetry(tx: CommandTx, connection: ConnectionId): Promise<void> {
  const copy = await lockCopy(tx, connection)
  if (copy?.pending !== true) return
  const [last] = await promisedOf(tx, connection)
  if (last !== undefined)
    await tx.update(lakeRun).set({ retryAt: null }).where(eq(lakeRun.id, last.id))
  await clearDue(tx, connection)
}

/**
 * What a starting round of every table takes over, in the transaction that opens it: any such start
 * ends the pending try. One that is due is this round, which counts on from the failed one, and reads every table
 * when that one was to and no start has cleared the saved places since.
 */
export async function takeRetry(tx: CommandTx, connection: ConnectionId) {
  const copy = await lockCopy(tx, connection)
  const [last] = copy?.due === true ? await promisedOf(tx, connection) : []
  if (last === undefined) {
    await dropRetry(tx, connection)
    return { attempt: 1, whole: false }
  }
  await clearDue(tx, connection)
  return { attempt: last.attempt + 1, whole: last.whole && copy?.wholeOwed === true }
}

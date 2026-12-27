/**
 * An unmarked table leaves in two steps, since AWS does not come back with a rollback (card #2422):
 * the save that unmarks it commits `unmarked_at` on its row, and `finishUnmarked` drops it and
 * deletes the row. Every writer of the copy finishes what it finds before its own work, and so does
 * the Hub's start, so a table is never left half dropped and counted as copied.
 */
import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { and, eq, isNotNull } from 'drizzle-orm'
import type { LakeTables } from '../../../infra/aws/aws.ts'
import type { CommandTx, CompanyScope, Database, ReadTx } from '../../../infra/database/database.ts'
import { allowIdle, transactionLock } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import type { TreatmentHooks } from './lake-close.ts'
import { lakeOf, openRoundOf } from './lake-close.ts'
import { copyLock } from './lake-copy-rows.ts'
import { dropTables } from './lake-drop.ts'
import { dropRetry } from './lake-retry.ts'
import type { DrainDeps, WriteDoor } from './lake-sweep.ts'
import { drainForExit, leavesNothing } from './lake-sweep.ts'
import { lakeCopy, lakeTable } from './schema.ts'

export type UnmarkDeps = Readonly<{
  tables: LakeTables
  log: FailureLog
  treatment?: (() => Pick<TreatmentHooks, 'endMove'>) | undefined
}>

type Of = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

// A table's three areas and its stopping point, each AWS call given 3 s.
const DROP_IDLE_MS = 30_000

function unmarkedOf(tx: ReadTx, connectionId: ConnectionId) {
  return tx
    .select({ id: lakeTable.id, name: lakeTable.name, silverName: lakeTable.silverName })
    .from(lakeTable)
    .where(and(eq(lakeTable.connectionId, connectionId), isNotNull(lakeTable.unmarkedAt)))
}

/** The connections of a company with a table still to drop. */
export async function unfinishedOf(tx: ReadTx) {
  return tx
    .selectDistinct({ connectionId: lakeTable.connectionId })
    .from(lakeTable)
    .where(isNotNull(lakeTable.unmarkedAt))
}

/**
 * Drops what the connection's saves unmarked, under the copy's lock, in the caller's transaction:
 * with AWS out it answers 503 and the rows keep their mark for the next writer. The last table of a
 * copy takes the copy and its next time with it.
 * The rounds stay: they are the connection's.
 */
export async function finishUnmarked(deps: UnmarkDeps, tx: CommandTx, at: Of): Promise<void> {
  await transactionLock(tx, copyLock(at.connectionId))
  if ((await unmarkedOf(tx, at.connectionId)).length === 0) return
  // A round writes what it reads: the drop waits for it, and the next writer does it.
  if ((await openRoundOf(tx, at.connectionId)) !== undefined) return
  // A move left half way holds the table under the other name: it ends before the drop.
  await deps.treatment?.().endMove(tx, at.companyId)
  const rows = await unmarkedOf(tx, at.connectionId)
  const lake = await lakeOf(tx, at.companyId)
  for (const row of rows) {
    await allowIdle(tx, DROP_IDLE_MS)
    if (lake !== null) await dropTables(deps, at, lake, [row])
    await tx.delete(lakeTable).where(eq(lakeTable.id, row.id))
  }
  const [left] = await tx
    .select({ id: lakeTable.id })
    .from(lakeTable)
    .where(eq(lakeTable.connectionId, at.connectionId))
    .limit(1)
  if (left !== undefined) return
  await leavesNothing(tx, at.connectionId)
  // The rounds stay without the copy, so none may go on promising a try.
  await dropRetry(tx, at.connectionId)
  await tx.delete(lakeCopy).where(eq(lakeCopy.connectionId, at.connectionId))
}

/**
 * `finishUnmarked` for a caller with no transaction of its own. When the drop takes the copy too,
 * the parameters its closed rounds left are deleted first: the copy cannot go while one is marked.
 */
export async function settleUnmarked(
  deps: UnmarkDeps & DrainDeps,
  door: WriteDoor,
  at: Of,
  skip: ReadonlySet<string>,
): Promise<void> {
  // Read with no lock: a save with nothing to drop queues on the copy only for its own write.
  const rows = await door((tx) =>
    tx
      .select({ unmarkedAt: lakeTable.unmarkedAt })
      .from(lakeTable)
      .where(eq(lakeTable.connectionId, at.connectionId)),
  )
  if (rows.every((row) => row.unmarkedAt === null)) return
  if (rows.every((row) => row.unmarkedAt !== null)) {
    await drainForExit(deps, {
      door,
      companyId: at.companyId,
      connection: at.connectionId,
      skip,
    })
  }
  await door((tx) => finishUnmarked(deps, tx, at))
}

/**
 * What a save unmarked and could not drop leaves before a round reads the copy's tables. With
 * nothing pending it only reads: the round's own write stays its first one.
 */
export async function settleBeforeRound(
  deps: UnmarkDeps & DrainDeps & Readonly<{ database: Database }>,
  at: CompanyScope,
  connectionId: ConnectionId,
  skip: ReadonlySet<string>,
): Promise<void> {
  const marked = await deps.database.read(at, unfinishedOf)
  if (!marked.some((each) => each.connectionId === connectionId)) return
  const of = { companyId: at.companyId, connectionId }
  await settleUnmarked(deps, (work) => deps.database.command(at, work), of, skip)
}

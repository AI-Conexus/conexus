import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import { eq, sql } from 'drizzle-orm'
import type { Writer } from '../../platform/database.ts'
import { violatedConstraint } from '../../platform/database.ts'
import { currentTraceParent } from '../../platform/trace.ts'
import { isRemoving } from '../connectors/public.ts'
import { takeRetry } from './lake-retry.ts'
import { lakeCopy, lakeRun } from './tables.ts'

type NewRound = Omit<typeof lakeRun.$inferInsert, 'startedAt' | 'attempt'> &
  Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/**
 * The round opened, its pending try taken with it; `started_at` is the database's clock. None when a
 * round is already open, the connection is being disconnected or it has no copy.
 */
export async function opened(write: Writer, row: NewRound) {
  try {
    return await write(async (tx) => {
      if (await isRemoving(tx, row)) return 'REMOVING'
      // Held as a foreign key would hold it: a save that takes the copy waits, or the round is not opened.
      const [copy] = await tx
        .select({ connectionId: lakeCopy.connectionId })
        .from(lakeCopy)
        .where(eq(lakeCopy.connectionId, row.connectionId))
        .for('key share')
      if (copy === undefined) return 'NO_COPY'
      // A round of new tables alone reads none the pending try is owed to, so the try stays.
      const retry = row.onlyTables
        ? { attempt: 1, whole: false }
        : await takeRetry(tx, row.connectionId)
      const whole = row.whole || retry.whole
      const [inserted] = await tx
        .insert(lakeRun)
        .values({
          ...row,
          whole,
          attempt: retry.attempt,
          traceParent: currentTraceParent(),
          startedAt: sql`statement_timestamp()`,
        })
        .returning({ startedAt: lakeRun.startedAt })
      if (inserted === undefined) throw new Error('the insert of the round returned no row')
      return { startedAt: inserted.startedAt, whole }
    })
  } catch (error) {
    if (violatedConstraint(error) === 'lake_run_open_key') return 'ALREADY_RUNNING'
    throw error
  }
}

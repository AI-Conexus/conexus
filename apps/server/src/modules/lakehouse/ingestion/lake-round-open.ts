import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { Writer } from '../../../infra/database/database.ts'
import { violatedConstraint, violatedReference } from '../../../infra/database/database.ts'
import { currentTraceParent } from '../../../infra/tracing/trace.ts'
import { isRemoving } from '../../connectors/index.ts'
import { takeRetry } from './lake-retry.ts'
import { lakeRun } from './schema.ts'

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
    // The database's own check: the copy left while the start was on its way.
    if (violatedReference(error) === 'lake_run_copy_fkey') return 'NO_COPY'
    throw error
  }
}

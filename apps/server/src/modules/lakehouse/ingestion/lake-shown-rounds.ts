import type { ConnectionId } from '@conexus/contracts'
import { and, desc, eq, inArray, or } from 'drizzle-orm'
import type { ReadTx } from '../../../infra/database/database.ts'
import { askedFor, latestRounds, RUN_COLUMNS } from './lake-run-view.ts'
import { lakeRun, lakeTableRun } from './schema.ts'

/**
 * The rounds the connection's page shows, the last of the connection and of each marked table, with
 * the rows of those rounds.
 */
export async function shownRounds(
  tx: ReadTx,
  connectionId: ConnectionId,
  tables: readonly Readonly<{ id: string; name: string }>[],
) {
  // Only the rounds shown: a round's row holds the samples of its machine.
  const ofConnection = tx
    .select({ id: lakeRun.id })
    .from(lakeRun)
    .where(and(eq(lakeRun.connectionId, connectionId), eq(lakeRun.discovery, false)))
    .orderBy(desc(lakeRun.startedAt))
    .limit(1)
  const ofTables = latestRounds(
    tx,
    tables.map((table) => table.id),
  )
  const runs = await tx
    .select(RUN_COLUMNS)
    .from(lakeRun)
    .where(or(inArray(lakeRun.id, ofConnection), inArray(lakeRun.id, ofTables)))
    .orderBy(desc(lakeRun.startedAt))
  // Each table's last round, which is not the connection's when that one was of new tables alone.
  const lastOf = new Map(
    tables.map((table) => [table.id, runs.find((each) => askedFor(each, table.name))]),
  )
  const carried =
    runs.length === 0
      ? []
      : await tx
          .select({
            runId: lakeTableRun.runId,
            tableId: lakeTableRun.tableId,
            read: lakeTableRun.read,
            written: lakeTableRun.written,
            whole: lakeTableRun.whole,
            applied: lakeTableRun.applied,
          })
          .from(lakeTableRun)
          .where(
            inArray(
              lakeTableRun.runId,
              runs.map((run) => run.id),
            ),
          )
  return { runs, lastOf, carried }
}

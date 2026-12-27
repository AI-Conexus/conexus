import { and, eq } from 'drizzle-orm'
import type { Database } from '../../platform/database.ts'
import type { RunEnd } from './lake-close.ts'
import { settleRestart } from './lake-restart.ts'
import type { Started } from './lake-spec.ts'
import { mayRetry, readCopy } from './lake-spec.ts'
import { lakeRun } from './tables.ts'

type Deps = Parameters<typeof settleRestart>[0] & Readonly<{ database: Database }>

/**
 * What an open round reads once the copy's account is settled: what it was opened for, or, when the
 * tables just left, every marked table from its start, whatever the round was opened to read.
 */
export async function restartedRound(
  deps: Deps,
  asked: Started,
): Promise<Readonly<{ kind: 'READS'; started: Started }> | RunEnd> {
  const { at, connection, run } = asked
  const restart = await settleRestart(deps, at, connection)
  if (restart.kind === 'FAILED') {
    const { code, system } = restart
    return { kind: 'ERROR', code, table: null, system }
  }
  if (restart.kind === 'MOVED') return { kind: 'INTERRUPTED' }
  if (restart.kind === 'CURRENT') return { kind: 'READS', started: asked }
  const copy = await readCopy(deps.database, at, connection)
  if (copy === null || copy.lake === null) return { kind: 'INTERRUPTED' }
  await deps.database.command(at, (tx) =>
    tx
      .update(lakeRun)
      .set({ onlyTables: null, retryable: mayRetry(asked, copy.tables) })
      .where(and(eq(lakeRun.id, run), eq(lakeRun.connectionId, connection))),
  )
  return { kind: 'READS', started: { ...asked, copy } }
}

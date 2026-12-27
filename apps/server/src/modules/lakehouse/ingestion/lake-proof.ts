import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { and, eq, gte } from 'drizzle-orm'
import type { Database } from '../../../infra/database/database.ts'
import { databaseFailure } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { logFailure } from '../../../infra/failure.ts'
import type { CopySource } from '../../connectors/index.ts'
import { lakeRun } from './schema.ts'

/** What the reading owed asks of the connectors. */
export type ProofSource = Pick<CopySource, 'unprovenSince' | 'prove'>

type ProofDeps = Readonly<{ database: Database; source: ProofSource; log: FailureLog }>

/**
 * A database connected again while a round was open had no reading, the round holding its one open
 * place: the round's end, whoever ends it, starts it. Read from the rows, so a restarted Hub owes it
 * too, and owed once: any discovery begun since the key was connected is that reading (card #2425).
 * It runs after the close committed, so it never throws: the close has more to do.
 */
export async function provedLate(
  deps: ProofDeps,
  at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>,
): Promise<void> {
  try {
    const since = await deps.source.unprovenSince(at)
    if (since === null) return
    const read = await deps.database.read(
      { kind: 'COMPANY', companyId: at.companyId, personId: null },
      (tx) =>
        tx
          .select({ id: lakeRun.id })
          .from(lakeRun)
          .where(
            and(
              eq(lakeRun.connectionId, at.connectionId),
              eq(lakeRun.discovery, true),
              gte(lakeRun.startedAt, since),
            ),
          )
          .limit(1),
    )
    if (read.length === 0) await deps.source.prove(at)
  } catch (error) {
    logFailure(deps.log, databaseFailure(error), { ...at }, 'COPY_RESTART_FAILED')
  }
}

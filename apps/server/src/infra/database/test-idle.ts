import { once } from 'node:events'
import type { TestDatabase } from '../../testing/test-database.ts'
import { withRoleLock } from '../../testing/test-database.ts'
import type { Database } from './database.ts'
import { RUNTIME_LOGIN } from './database.ts'
import { TEST_IDLE_MS } from './test-mastra-database.ts'

/**
 * Resolves once the pool holds no connection, as when nobody uses Conexus (data D27). The test pool
 * idles for `TEST_IDLE_MS`; a pool that ignores it takes production's 10 s and the wait is cut, so
 * the short idle time is proved by this call failing.
 */
export async function whenIdle(database: Database): Promise<void> {
  const pool = database.libraryOrm({}).$client
  const signal = AbortSignal.timeout(TEST_IDLE_MS + 4_000)
  while (pool.totalCount > 0) await once(pool, 'remove', { signal })
}

/**
 * The Hub's login drops a transaction idle this long in this database only, so a test of a wait
 * that must outlive the limit waits seconds instead of production's 10 s. The pooled connections
 * open before this are dropped first, since a setting reaches only new sessions.
 */
export async function limitIdle(test: TestDatabase, ms: number): Promise<void> {
  const name = new URL(test.ownerUrl.reveal()).pathname.slice(1)
  await withRoleLock(() =>
    test.asOwner(
      `alter role ${RUNTIME_LOGIN} in database ${name} set idle_in_transaction_session_timeout = '${ms}ms'`,
    ),
  )
  await whenIdle(test.database)
}

/**
 * "Conectar de novo" with another account: what was copied is the old account's, and a whole read
 * alone would keep the rows of a table the new one has empty. So the save of the login only notes it
 * (`restart_owed`), and the next round first drops every table of the copy with its stopping point,
 * then reads each as a first load. The tables, their grants and the history of the rounds stay.
 */
import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { LakeTables } from '../../platform/aws.ts'
import type { CommandTx, CompanyScope, Database } from '../../platform/database.ts'
import { allowIdle, transactionLock } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { TreatmentHooks } from './lake-close.ts'
import { lakeOf, openRoundOf } from './lake-close.ts'
import { copyLock } from './lake-copy-rows.ts'
import { dropTables } from './lake-drop.ts'
import { lakeCopy, lakeTable } from './tables.ts'

type Deps = Readonly<{
  database: Database
  tables: LakeTables
  log: FailureLog
  treatment?: (() => Pick<TreatmentHooks, 'endMove'>) | undefined
}>

// A table's three areas and its stopping point, each AWS call given 3 s.
const DROP_IDLE_MS = 30_000

/** Inside the transaction that writes the new login, so neither stands without the other. */
export async function oweRestart(tx: CommandTx, connectionId: ConnectionId): Promise<void> {
  await tx
    .update(lakeCopy)
    .set({ restartOwed: true })
    .where(eq(lakeCopy.connectionId, connectionId))
}

async function owed(tx: CommandTx, connectionId: ConnectionId) {
  const [copy] = await tx
    .select({ owed: lakeCopy.restartOwed })
    .from(lakeCopy)
    .where(eq(lakeCopy.connectionId, connectionId))
  return copy?.owed === true
}

async function restarted(deps: Deps, tx: CommandTx, companyId: CompanyId, id: ConnectionId) {
  await transactionLock(tx, copyLock(id))
  // An open round reads with the old login: the drop waits for it, and the next round does it.
  if (!(await owed(tx, id)) || (await openRoundOf(tx, id)) !== undefined) return
  await deps.treatment?.().endMove(tx, companyId)
  const rows = await tx
    .select({ name: lakeTable.name, silverName: lakeTable.silverName })
    .from(lakeTable)
    .where(eq(lakeTable.connectionId, id))
  const lake = await lakeOf(tx, companyId)
  if (lake !== null) {
    for (const row of rows) {
      await allowIdle(tx, DROP_IDLE_MS)
      await dropTables(deps, { companyId, connectionId: id }, lake, [row])
    }
  }
  await tx
    .update(lakeTable)
    .set({ rows: null, bytes: null, lastRunId: null, sourceState: null, headerChange: null })
    .where(eq(lakeTable.connectionId, id))
  await tx.update(lakeCopy).set({ restartOwed: false }).where(eq(lakeCopy.connectionId, id))
  deps.log.info({ companyId, connectionId: id, tables: rows.length }, 'COPY_RESTARTED')
}

/** With AWS out it answers 503 and the copy stays owed, so no round reads over the old account. */
export async function settleRestart(deps: Deps, at: CompanyScope, connectionId: ConnectionId) {
  await deps.database.command(at, (tx) => restarted(deps, tx, at.companyId, connectionId))
}

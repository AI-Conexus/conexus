/**
 * "Conectar de novo" with another account: what was copied is the old account's, and a whole read
 * alone would keep the rows of a table the new one has empty. The save of the login keeps which
 * account was copied; the next round compares, proves the new login reaches the source, and only
 * then drops every table of the copy with its stopping point and reads each as a first load. The
 * tables, their grants and the history of the rounds stay.
 */
import type { CompanyId, ConnectionId, PersonId } from '@conexus/contracts'
import { and, eq, exists, gt, sql } from 'drizzle-orm'
import type { LakeTables } from '../../../infra/aws/aws.ts'
import type { CommandTx, CompanyScope, Database, ReadTx } from '../../../infra/database/database.ts'
import { allowIdle, transactionLock } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import type { CopyRefused, CopySource } from '../../connectors/index.ts'
import type { TreatmentHooks } from './lake-close.ts'
import { lakeOf } from './lake-close.ts'
import { copyLock } from './lake-copy-rows.ts'
import { dropTables } from './lake-drop.ts'
import { lakeCopy, lakeTable } from './schema.ts'

type Deps = Readonly<{
  database: Database
  tables: LakeTables
  log: FailureLog
  source: Pick<CopySource, 'account' | 'proves'>
  treatment?: (() => Pick<TreatmentHooks, 'endMove'>) | undefined
}>

// A table's three areas and its stopping point, each AWS call given 3 s.
const DROP_IDLE_MS = 30_000

/**
 * The account the rows are of, when the connection has a copy; `account` null: the login's.
 * `answered` is the account the person answered about, while the copy still owes that answer.
 */
export async function heldAccount(tx: ReadTx, connectionId: ConnectionId) {
  const marked = tx
    .select({ one: sql`1` })
    .from(lakeTable)
    .where(eq(lakeTable.connectionId, connectionId))
  const [copy] = await tx
    .select({ account: lakeCopy.copiedAccount, answered: lakeCopy.answeredAccount })
    .from(lakeCopy)
    .where(and(eq(lakeCopy.connectionId, connectionId), exists(marked)))
  return copy
}

export type Answer = Readonly<{ account: string; same: boolean; by: PersonId }>

/** Inside the transaction that writes the new login, so neither stands without the other. */
export async function noteAccount(
  tx: CommandTx,
  connectionId: ConnectionId,
  { before, answer }: Readonly<{ before: string; answer?: Answer | undefined }>,
): Promise<void> {
  const said =
    answer === undefined
      ? {}
      : {
          answeredAccount: answer.account,
          answeredSame: answer.same,
          answeredBy: answer.by,
          answeredAt: sql`statement_timestamp()`,
        }
  await tx
    .update(lakeCopy)
    .set({ copiedAccount: sql`coalesce(${lakeCopy.copiedAccount}, ${before})`, ...said })
    .where(eq(lakeCopy.connectionId, connectionId))
}

/** The `silver` tables whose copy left for another account after `since`. */
export async function restartedSilverSince(tx: ReadTx, since: Date): Promise<ReadonlySet<string>> {
  const rows = await tx
    .select({ name: lakeTable.name, silverName: lakeTable.silverName })
    .from(lakeTable)
    .innerJoin(lakeCopy, eq(lakeCopy.connectionId, lakeTable.connectionId))
    .where(gt(lakeCopy.restartedAt, since))
  return new Set(rows.map((row) => row.silverName ?? row.name))
}

/** What the rows are of against the login's account now. */
async function standingIn(deps: Deps, tx: ReadTx, companyId: CompanyId, id: ConnectionId) {
  const [copy] = await tx
    .select({
      copied: lakeCopy.copiedAccount,
      answered: lakeCopy.answeredAccount,
      same: lakeCopy.answeredSame,
    })
    .from(lakeCopy)
    .where(eq(lakeCopy.connectionId, id))
  if (!copy?.copied) return { kind: 'CURRENT' as const }
  const account = await deps.source.account(tx, { companyId, connectionId: id })
  if (account === copy.copied) return { kind: 'BACK' as const, account }
  const vouched = copy.same === true && copy.answered === account
  return { kind: vouched ? ('VOUCHED' as const) : ('OTHER' as const), account }
}

/** The login is of an account the rows are not of: the round that opened before it reads no further. */
export async function accountMoved(deps: Deps, at: CompanyScope, id: ConnectionId) {
  const standing = await deps.database.read(at, (tx) => standingIn(deps, tx, at.companyId, id))
  return standing.kind !== 'CURRENT' && standing.kind !== 'BACK'
}

async function dropped(deps: Deps, tx: CommandTx, companyId: CompanyId, id: ConnectionId) {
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
  await tx
    .update(lakeCopy)
    .set({ restartedAt: sql`statement_timestamp()` })
    .where(eq(lakeCopy.connectionId, id))
  deps.log.info({ companyId, connectionId: id, tables: rows.length }, 'COPY_RESTARTED')
}

export type Restart = Readonly<{ kind: 'CURRENT' | 'RESTARTED' | 'MOVED' }> | CopyRefused

/**
 * Before the open round reads. A login that does not reach the source leaves the rows where they
 * are and the copy owing, and the round ends with the source's refusal. With AWS out it answers 503.
 */
export async function settleRestart(deps: Deps, at: CompanyScope, id: ConnectionId) {
  const found = await deps.database.read(at, (tx) => standingIn(deps, tx, at.companyId, id))
  if (found.kind === 'CURRENT') return { kind: 'CURRENT' } satisfies Restart
  if (found.kind !== 'BACK') {
    const refused = await deps.source.proves({ companyId: at.companyId, connectionId: id })
    if (refused !== null) return refused satisfies Restart
  }
  return deps.database.command(at, async (tx): Promise<Restart> => {
    await transactionLock(tx, copyLock(id))
    const standing = await standingIn(deps, tx, at.companyId, id)
    // Connected again while the source was asked: what was proven is not this login.
    if ('account' in standing && 'account' in found && standing.account !== found.account)
      return { kind: 'MOVED' }
    if (standing.kind === 'OTHER') await dropped(deps, tx, at.companyId, id)
    // Who answered what stays as the record; the answer no longer stands for an account.
    await tx
      .update(lakeCopy)
      .set({ copiedAccount: null, answeredAccount: null })
      .where(eq(lakeCopy.connectionId, id))
    return { kind: standing.kind === 'OTHER' ? 'RESTARTED' : 'CURRENT' }
  })
}

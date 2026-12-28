import type { CompanyId, ConnectionId, PersonId } from '@conexus/contracts'
import { and, eq, sql } from 'drizzle-orm'
import type { CommandTx, Database, Scope } from '../../infra/database/database.ts'
import { databaseFailure } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { logFailure } from '../../infra/failure.ts'
import { NOT_REMOVING } from './removing.ts'
import { connection, databaseConnectivity } from './schema.ts'

// The one owner of what a login said about a connection's key (card #2424). Every path that logs in
// tells it, and only a refused login or an accepted one moves the state: a network fall, a 5xx, a
// rate limit or an ended OAuth access key says nothing about the key. The key's own life (NEW when
// one arrives, REMOVING when it leaves) is written where the key is.

/** What a login was made with. A key connected after it is another, which it says nothing about. */
export type KeyUsed =
  /** The row as the caller opened it. */
  | Readonly<{ linkedAt: string }>
  /** A round that started then; a key connected later is not the one it took. */
  | Readonly<{ startedAt: Date }>
  /** The revision a refresh of an OAuth grant started from. */
  | Readonly<{ revision: number }>

export type ConnectionAt = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/** A connection that worked until this refusal: whoever manages connections is told once. */
export type Fall = ConnectionAt & Readonly<{ at: Date }>

/** What a refusal needs: the Hub's database, and the bell for a fall (handed in by `main.ts`). */
export type RefusalDeps = Readonly<{
  database: Database
  connectionRefused: (fall: Fall) => Promise<void>
}>

function ofKey(at: ConnectionAt, used: KeyUsed) {
  const made =
    'linkedAt' in used
      ? sql`${connection.linkedAt} = ${used.linkedAt}::timestamptz`
      : 'startedAt' in used
        ? // A `Date` keeps milliseconds, the column microseconds.
          sql`date_trunc('milliseconds', ${connection.linkedAt}) <= ${used.startedAt.toISOString()}::timestamptz`
        : eq(connection.revision, used.revision)
  return and(
    eq(connection.id, at.connectionId),
    eq(connection.companyId, at.companyId),
    NOT_REMOVING,
    made,
  )
}

/** The row held until the transaction ends, so two logins of one key write one after the other. */
async function held(tx: CommandTx, at: ConnectionAt, used: KeyUsed) {
  const [row] = await tx
    .select({ state: connection.state })
    .from(connection)
    .where(ofKey(at, used))
    .for('no key update')
  return row
}

/**
 * The provider refused the key: NEEDS_REAUTH. `refused_at` keeps when it was first refused; a
 * person's Testar (`tester`) dates the test again, never that. A row refused before the column has
 * no date to keep. Answers the fall when the connection worked until now.
 */
export async function refuseKeyIn(
  tx: CommandTx,
  at: ConnectionAt,
  used: KeyUsed,
  tester: PersonId | null = null,
): Promise<Fall | null> {
  const row = await held(tx, at, used)
  if (row === undefined || (row.state === 'NEEDS_REAUTH' && tester === null)) return null
  const first = row.state === 'NEEDS_REAUTH' ? {} : { refusedAt: sql`statement_timestamp()` }
  const [written] = await tx
    .update(connection)
    .set({
      state: 'NEEDS_REAUTH',
      testedAt: sql`statement_timestamp()`,
      testedBy: tester,
      ...first,
    })
    .where(ofKey(at, used))
    .returning({ at: connection.testedAt })
  if (row.state !== 'ACTIVE' || written?.at == null) return null
  const { companyId, connectionId } = at
  return { companyId, connectionId, at: written.at }
}

/**
 * The provider took the key: ACTIVE, dated now, by the person who tested it or by the Hub. Answers
 * whether the connection did not work until now, so the caller starts its copy (`keyRecovered`).
 */
export async function acceptKeyIn(
  tx: CommandTx,
  at: ConnectionAt,
  used: KeyUsed,
  tester: PersonId | null = null,
): Promise<boolean> {
  const row = await held(tx, at, used)
  if (row === undefined) return false
  await tx
    .update(connection)
    .set({
      ...{ state: 'ACTIVE', refusedAt: null },
      ...{ testedAt: sql`statement_timestamp()`, testedBy: tester },
    })
    .where(ofKey(at, used))
  return row.state !== 'ACTIVE'
}

/**
 * A connection that works again starts its copy at once (card #2425). It never throws: the state
 * is written, and the copy's clock still comes.
 */
export async function keyRecovered(
  deps: Readonly<{
    discovery: Readonly<{ copy(at: ConnectionAt): Promise<unknown> }>
    log: FailureLog
  }>,
  at: ConnectionAt,
): Promise<void> {
  try {
    await deps.discovery.copy(at)
  } catch (error) {
    logFailure(deps.log, databaseFailure(error), { ...at }, 'COPY_RESTART_FAILED')
  }
}

/**
 * Since when a database's key has waited for a login to say something of it: NEW, and from the
 * moment it was connected. Null for every other connection, whose key a person or a round proves.
 */
export async function unprovenSince(
  database: Database,
  scope: Scope,
  at: ConnectionAt,
): Promise<Date | null> {
  const [row] = await database.read(scope, (tx) =>
    tx
      .select({ since: connection.linkedAt })
      .from(connection)
      .innerJoin(databaseConnectivity, eq(databaseConnectivity.connectionId, connection.id))
      .where(
        and(
          eq(connection.id, at.connectionId),
          eq(connection.companyId, at.companyId),
          eq(connection.state, 'NEW'),
        ),
      ),
  )
  return row?.since ?? null
}

/**
 * The reading that proves a new login, for a database whose round held the connection's one open
 * place when the key arrived (card #2425). It never throws: a person's Testar still reads.
 */
export async function proveKey(
  deps: Readonly<{
    discovery: Readonly<{ start(at: ConnectionAt): Promise<unknown> }>
    log: FailureLog
  }>,
  at: ConnectionAt,
): Promise<void> {
  try {
    await deps.discovery.start(at)
  } catch (error) {
    logFailure(deps.log, databaseFailure(error), { ...at }, 'COPY_RESTART_FAILED')
  }
}

/** `refuseKeyIn` in a command of its own, then the notice of a fall. */
export async function keyRefused(
  deps: RefusalDeps,
  scope: Scope,
  at: ConnectionAt,
  used: KeyUsed,
): Promise<void> {
  const fall = await deps.database.command(scope, (tx) => refuseKeyIn(tx, at, used))
  if (fall !== null) await deps.connectionRefused(fall)
}

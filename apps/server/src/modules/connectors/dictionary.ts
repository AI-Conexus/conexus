import type { discoverTables } from '@conexus/connectors'
import { sourceOf, sourceServed } from '@conexus/connectors'
import type { ConnectionId } from '@conexus/contracts'
import type { SQL } from 'drizzle-orm'
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm'
import { databaseFailure } from '../../infra/database/database.ts'
import { logFailure } from '../../infra/failure.ts'
import type { CopyColumn, CopyColumns, DictionaryRead } from './copy-columns.ts'
import { systemMessageOf } from './copy-columns.ts'
import type { CopyAsk } from './copy-dictionary.ts'
import { dictionaryIn, readsFor } from './copy-dictionary.ts'
import type { Where } from './copy-source-database.ts'
import { databaseColumns, scopeOf } from './copy-source-database.ts'
import type { OpenedConnection } from './executor.ts'
import { keyRefused } from './key-state.ts'
import type { Deps } from './rows.ts'
import { connection, discoveredTable } from './schema.ts'
import type { ConnectionSession } from './tokens.ts'
import { sessionFor } from './tokens.ts'

// What a kit connector's source says of its declared tables, read from the source here alone and
// kept (card #2423): a screen reads what is kept, with its date, and never calls the system.

type Kept = Extract<CopyColumns, { kind: 'READ' | 'NOT_SERVED' }>

/** The last answer wins for each table it speaks of; a table the source did not answer keeps its own. */
async function keep(deps: Deps, at: Where, found: OpenedConnection, read: Kept): Promise<void> {
  const declared = found.connector.tables?.declared ?? []
  const answered =
    read.kind === 'NOT_SERVED'
      ? declared
      : declared.filter((each) => {
          const source = sourceOf(each)
          return read.columns.has(source) || read.missing.has(source)
        })
  if (answered.length === 0) return
  await deps.database.command(scopeOf(at), async (tx) => {
    // A key connected since, or a connection being removed, is not what this answer spoke of.
    const [row] = await tx
      .select({ id: connection.id })
      .from(connection)
      .where(
        and(
          eq(connection.id, at.connectionId),
          eq(connection.companyId, at.companyId),
          sql`${connection.linkedAt} = ${found.linkedAt}::timestamptz`,
        ),
      )
      .for('no key update')
    if (row === undefined) return
    const spoken = answered.map((each) => sourceOf(each))
    await tx.delete(discoveredTable).where(
      and(
        eq(discoveredTable.connectionId, at.connectionId),
        // A verdict against the source replaces every row, and any answer ends it.
        read.kind === 'NOT_SERVED'
          ? undefined
          : or(inArray(discoveredTable.source, spoken), isNotNull(discoveredTable.notServed)),
      ),
    )
    await tx.insert(discoveredTable).values(
      answered.map((each) => {
        const source = sourceOf(each)
        const columns = read.kind === 'READ' ? read.columns.get(source) : undefined
        return {
          connectionId: at.connectionId,
          companyId: at.companyId,
          source,
          label: each.label['pt-BR'],
          copyable: true,
          key: [...each.key],
          columns: columns === undefined ? null : [...columns],
          notServed: read.kind === 'NOT_SERVED' ? { reason: read.reason, text: read.text } : null,
          readAt: sql`statement_timestamp()`,
        }
      }),
    )
  })
}

/** Whether the copy serves the source, and then its declared tables' columns. */
async function asked(
  reach: Parameters<typeof discoverTables>[0],
  tables: NonNullable<OpenedConnection['connector']['tables']>,
  ask: CopyAsk | undefined,
) {
  const served = await sourceServed(reach)
  if (served.kind === 'NOT_SERVED') return served
  if (served.kind === 'LOGIN_REFUSED') return { kind: served.kind, system: served.failed.system }
  return dictionaryIn(reach, tables, ask)
}

/**
 * The connection's turn is taken by each of the reading's calls alone, so a Testar or an app's call
 * goes between two of them. A call whose turn does not come is the source out of reach, and so is
 * one after the session closed: the connection's key changed or left while the reading ran.
 */
function turnByCall(deps: Deps, at: Where, found: OpenedConnection): ConnectionSession {
  const session = sessionFor(deps, scopeOf(at), found)
  return {
    ...session,
    async call(work, signal) {
      async function taken() {
        if (session.closed()) return { value: { kind: 'UNREACHABLE', native: null } as const }
        return { value: await session.call(work, signal) }
      }
      const done = await deps.limits.inTurn(found.id, deps.callDeadlineMs, taken, signal)
      return 'value' in done ? done.value : { kind: 'UNREACHABLE', native: null }
    },
  }
}

/** Asks the source what it has and keeps the answer. A refused login reaches the key's owner. */
export async function readSource(
  deps: Deps,
  at: Where,
  found: OpenedConnection,
  ask?: CopyAsk,
): Promise<CopyColumns> {
  const { connector } = found
  const tables = connector.tables
  // An account's own tables are not kept, so a reading that asks of none has nothing to read them for.
  const nothing = tables?.declared.length === 0 && ask === undefined
  if (tables === undefined || nothing)
    return { kind: 'READ', columns: new Map(), missing: new Set() }
  const reach = {
    connector,
    session: turnByCall(deps, at, found),
    send: deps.executor.tableSend(found),
    account: { ref: found.accountRef },
    signal: AbortSignal.timeout(deps.callDeadlineMs * readsFor(tables)),
  }
  const read = await asked(reach, tables, ask)
  if (read.kind === 'LOGIN_REFUSED') {
    await keyRefused(deps, scopeOf(at), at, { linkedAt: found.linkedAt })
    return { kind: read.kind, system: systemMessageOf(read.system) }
  }
  if (read.kind !== 'UNAVAILABLE') await keep(deps, at, found, read)
  return read
}

/** What is kept of a connection's tables, and since when; nothing asks the source. */
export async function storedDictionary(deps: Deps, at: Where) {
  return kept(deps, at, sql<CopyColumn[] | null>`${discoveredTable.columns}`)
}

/** `storedDictionary` with each table's number of columns, counted by the database. */
export async function storedCounts(deps: Deps, at: Where) {
  return kept(deps, at, sql<number | null>`jsonb_array_length(${discoveredTable.columns})`)
}

async function kept<Columns>(
  deps: Deps,
  at: Where,
  columnsAs: SQL<Columns | null>,
): Promise<Readonly<{ read: DictionaryRead<Columns>; readAt: string | null }>> {
  const rows = await deps.database.read(scopeOf(at), (tx) =>
    tx
      .select({
        source: discoveredTable.source,
        columns: columnsAs,
        readAt: discoveredTable.readAt,
        notServed: discoveredTable.notServed,
      })
      .from(discoveredTable)
      .where(
        and(eq(discoveredTable.connectionId, at.connectionId), isNotNull(discoveredTable.readAt)),
      ),
  )
  const times = rows.flatMap((row) => (row.readAt === null ? [] : [row.readAt.getTime()]))
  if (times.length === 0) return { read: { kind: 'UNAVAILABLE' }, readAt: null }
  // The oldest: a table the last reading did not answer is as old as its own.
  const readAt = new Date(Math.min(...times)).toISOString()
  const verdict = rows.find((row) => row.notServed !== null)?.notServed
  if (verdict) return { read: { kind: 'NOT_SERVED', ...verdict }, readAt }
  const columns = new Map(
    rows.flatMap((row) => (row.columns === null ? [] : [[row.source, row.columns] as const])),
  )
  const missing = new Set(rows.flatMap((row) => (row.columns === null ? [row.source] : [])))
  return { read: { kind: 'READ', columns, missing }, readAt }
}

/** A connection's columns: a database's are the lake's, a kit's those of its kept dictionary. */
export async function columnsHeld<Columns>(
  deps: Deps,
  at: Where,
  dictionary: (
    deps: Deps,
    at: Where,
  ) => Promise<{ read: DictionaryRead<Columns>; readAt: string | null }>,
  readings: Readonly<{ isReading(connectionId: ConnectionId): boolean }>,
) {
  const database = await databaseColumns(deps, at)
  if (database !== null) return { read: database, kit: null }
  // Asked before the rows are read: a reading that ends in between then answers as running, and the
  // screen reads again. Asked after, it answers "never read, not reading", and the screen stops.
  const reading = readings.isReading(at.connectionId)
  const { read, readAt } = await dictionary(deps, at)
  return { read, kit: { readAt, reading } }
}

/** The readings asked from a screen, one a connection at a time, in this process. */
export function dictionaryReadings(deps: Deps, read: (at: Where) => Promise<unknown>) {
  const running = new Map<ConnectionId, Promise<void>>()
  return Object.freeze({
    start(at: Where): void {
      if (running.has(at.connectionId)) return
      const reading = read(at)
        .then(() => undefined)
        .catch((error: unknown) => {
          const fields = { companyId: at.companyId, connectionId: at.connectionId }
          logFailure(deps.log, databaseFailure(error), fields, 'DICTIONARY_READ_FAILED')
        })
        .finally(() => running.delete(at.connectionId))
      running.set(at.connectionId, reading)
    },
    isReading: (connectionId: ConnectionId) => running.has(connectionId),
    /** Resolves when no reading runs: a test's wait. */
    async idle(): Promise<void> {
      while (running.size > 0) await Promise.all(running.values())
    },
  })
}

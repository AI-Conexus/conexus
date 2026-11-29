import { join } from 'node:path'
import type { CompanyId, InvitationId, PersonId } from '@conexus/hub-api'
import type { AnyRelations, EmptyRelations } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'
import { z } from 'zod'
import type { FailureLog } from './failure.ts'
import { Failure, logFailure } from './failure.ts'
import { Secret } from './secret.ts'

export const MIGRATIONS_FOLDER = join(import.meta.dirname, '..', '..', 'migrations')
export const POOL_LIMITS = {
  // 20: an app's call holds none while the provider answers (D22), so this is the calls' short
  // transactions at once. Neon's smallest machine allows about 104 connections, less Mastra's pool
  // and the reserved ones (neon.com/docs/connect/connection-pooling#connection-limits, read at build).
  max: 20,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 10_000,
  min: 0,
} as const
// The one deadline of a connection's replies while it is checked out (code C57), owned by the pool
// in openDatabase below.
const READ_DEADLINE_MS = 15_000

/**
 * The two waits a test cannot afford at production's length: how long an unused connection stays,
 * and how long a checked-out one may wait for a reply. Each defaults to the constant above; only a
 * test passes its own, and `main.ts` passes none.
 */
export type PoolTimings = { readonly idleTimeoutMillis: number; readonly readDeadlineMs: number }
export const POOL_TIMINGS: PoolTimings = {
  idleTimeoutMillis: POOL_LIMITS.idleTimeoutMillis,
  readDeadlineMs: READ_DEADLINE_MS,
}

const UNAVAILABLE_SQLSTATES = /^(08.{3}|57P0[123]|57014)$/

export type DatabaseUrl = Secret<'DatabaseUrl'>
export const DatabaseUrl = {
  parse(value: string): DatabaseUrl {
    const url = URL.parse(value)
    if (url === null || !['postgres:', 'postgresql:'].includes(url.protocol)) {
      throw new TypeError('not a PostgreSQL URL')
    }
    return new Secret('DatabaseUrl', value)
  },
}

type Orm<R extends AnyRelations = EmptyRelations> = NodePgDatabase<R> & { $client: pg.Pool }
type Transaction<R extends AnyRelations = EmptyRelations> = Parameters<
  Parameters<Orm<R>['transaction']>[0]
>[0]
export type ReadTx = Pick<Transaction, 'select' | 'selectDistinct' | 'selectDistinctOn' | 'execute'>
export type CommandTx = Transaction
type LibraryTx<R extends AnyRelations> = Transaction<R>

/**
 * Whose rows a transaction reaches (decision 0039): its kind sets the role, and its ids the values
 * the row policies read. The caller takes it from the session or from a proof, never from a body.
 * A company scope with no person is the Hub's own work on that company: the apps' repair at start.
 */
export type Scope =
  | { kind: 'COMPANY'; companyId: CompanyId; personId: PersonId | null }
  | { kind: 'PERSON'; personId: PersonId }
  | { kind: 'INVITATION'; invitationId: InvitationId; personId: PersonId | null }
  | { kind: 'OPERATOR'; personId: PersonId; companyId: CompanyId | null }

/** The Hub's own work on one company: its login, no person (data D20). */
export type CompanyScope = Extract<Scope, { kind: 'COMPANY' }>

/** A member's work on their company: the scope of the person and the company of the session. */
export function memberScope(who: {
  personId: PersonId
  companyId: CompanyId
}): CompanyScope & { personId: PersonId } {
  return { kind: 'COMPANY', companyId: who.companyId, personId: who.personId }
}

/**
 * Who opens the transaction a write runs in: the clock, in the company's scope, or a route, inside
 * the admission that holds the person's role until it commits (security S8).
 */
export type Writer = <T>(work: (tx: CommandTx) => Promise<T>) => Promise<T>

// Constants of the program, so the role is never a value from outside (data D20).
export const SCOPE_ROLES = {
  COMPANY: 'hub_company',
  PERSON: 'hub_person',
  INVITATION: 'hub_invitation',
  OPERATOR: 'hub_operator',
} as const satisfies Record<Scope['kind'], string>

const SETTINGS = {
  companyId: 'conexus.company_id',
  personId: 'conexus.person_id',
  invitationId: 'conexus.invitation_id',
} as const

function setting(name: string) {
  return sql.raw(`nullif(current_setting('${name}', true), '')`)
}

/** What a row policy reads of its transaction's scope: nothing, when the scope has no such id. */
export const scoped = {
  companyId: setting(SETTINGS.companyId),
  personId: setting(SETTINGS.personId),
  invitationId: setting(SETTINGS.invitationId),
}

/** The row policy of a company's own rows: the scope's company, and no other. */
export const COMPANY_ROW = sql`company_id = ${scoped.companyId}`

export type Database = Readonly<{
  read<T>(scope: Scope, work: (tx: ReadTx) => Promise<T>): Promise<T>
  command<T>(scope: Scope, work: (tx: CommandTx) => Promise<T>): Promise<T>
  /**
   * For a library's own adapter outside a transaction, which checks the rows it reads itself (data
   * D19, D21): sessions, accounts and people, never a company's tables. The relations are the
   * library's, so its joins run as one query each.
   */
  libraryOrm<R extends AnyRelations>(relations: R): Orm<R>
  /** A command whose transaction carries the library's relations, for its adapter to join on. */
  libraryCommand<R extends AnyRelations, T>(
    relations: R,
    scope: Scope,
    work: (tx: LibraryTx<R>) => Promise<T>,
  ): Promise<T>
  /**
   * The person's own scope inside a company command, and back, for the invitation pace, which counts
   * what the person sent in every company.
   */
  asPerson<T>(tx: CommandTx, work: (tx: CommandTx) => Promise<T>): Promise<T>
  /** The installation's own rows, in the Hub's login: its starts, and the checks of the boot. */
  installation<T>(work: (tx: CommandTx) => Promise<T>): Promise<T>
  /** The installation's own rows, read only: the status page's starts. */
  installationRead<T>(work: (tx: ReadTx) => Promise<T>): Promise<T>
  /** The installation's first administrator, before any person exists to scope a command. */
  libraryInstallation<R extends AnyRelations, T>(
    relations: R,
    work: (tx: LibraryTx<R>) => Promise<T>,
  ): Promise<T>
  close(): Promise<void>
}>

// Mastra's storage adapter wraps every failure of its database in an error with these stable
// fields, its own defects too ("Thread … not found", a row that is not JSON).
const MastraStorageFailure = z.object({
  domain: z.literal('STORAGE'),
  category: z.literal('THIRD_PARTY'),
})

// A socket that would not open or was cut: Node's system error names its call and code.
const SocketFailure = z.object({ syscall: z.string(), code: z.string().regex(/^E[A-Z]+$/) })

// pg-pool's two timeouts: no free connection in time, and a connection that did not open in time.
const POOL_TIMEOUTS = new Set([
  'timeout exceeded when trying to connect',
  'Connection terminated due to connection timeout',
])

/** The causes hold a connection pg or pg-pool lost: a socket failure, or one of the pool's timeouts. */
function lostConnection(error: unknown): boolean {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (POOL_TIMEOUTS.has(cause.message) || SocketFailure.safeParse(cause).success) return true
    if (cause instanceof AggregateError && cause.errors.some(lostConnection)) return true
  }
  return false
}

/**
 * A database error is mapped by its SQLSTATE (code C52); any other error is the program's. Mastra's
 * storage failure is the database unavailable only when its causes hold a lost connection; its
 * other failures are the program's, since trying again does not mend them.
 */
export function databaseFailure(error: unknown): Failure {
  if (error instanceof Failure) return error
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof pg.DatabaseError) {
      const unavailable = UNAVAILABLE_SQLSTATES.test(cause.code ?? '')
      return new Failure(unavailable ? 'DATABASE_UNAVAILABLE' : 'INTERNAL_UNEXPECTED', { cause })
    }
  }
  const unreachable = MastraStorageFailure.safeParse(error).success && lostConnection(error)
  return new Failure(unreachable ? 'DATABASE_UNAVAILABLE' : 'INTERNAL_UNEXPECTED', { cause: error })
}

/** The constraint a unique violation (23505) names, read by SQLSTATE and name (code C52). */
export function violatedConstraint(error: unknown): string | undefined {
  return constraintOf(error, '23505')
}

/** The foreign key a reference violation (23503) names, read by SQLSTATE and name (code C52). */
export function violatedReference(error: unknown): string | undefined {
  return constraintOf(error, '23503')
}

/** The check constraint a violation (23514) names, read by SQLSTATE and name (code C52). */
export function violatedCheck(error: unknown): string | undefined {
  return constraintOf(error, '23514')
}

function constraintOf(error: unknown, sqlstate: string): string | undefined {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if (cause instanceof pg.DatabaseError) {
      return cause.code === sqlstate ? cause.constraint : undefined
    }
  }
  return undefined
}

/**
 * Makes a second command on the same key wait for the first one's transaction to end (code C65).
 * The key is hashed to the 64 bits of an advisory lock.
 */
export async function transactionLock(tx: CommandTx, key: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`)
}

const NO_RELATIONS: EmptyRelations = {}
const READ = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const
const WRITE = { isolationLevel: 'read committed', accessMode: 'read write' } as const

/** The values the row policies read, each bound and local to the transaction (data D20, D25). */
async function enter(tx: CommandTx, scope: Scope): Promise<void> {
  const companyId = 'companyId' in scope ? (scope.companyId ?? '') : ''
  const invitationId = scope.kind === 'INVITATION' ? scope.invitationId : ''
  try {
    await tx.execute(sql.raw(`set local role ${SCOPE_ROLES[scope.kind]}`))
    await tx.execute(sql`select set_config(${SETTINGS.companyId}, ${companyId}, true),
      set_config(${SETTINGS.personId}, ${scope.personId ?? ''}, true),
      set_config(${SETTINGS.invitationId}, ${invitationId}, true)`)
  } catch (error) {
    // Nothing runs outside its scope: a transaction that cannot enter it ends here.
    throw new Failure('DATABASE_UNAVAILABLE', { cause: error })
  }
}

/**
 * Runs `work` as the person of the company scope `tx` entered, then enters that scope again. After a
 * database error the transaction is aborted, re-entry fails, and the first failure is the one that
 * tells why; otherwise a caller that goes on is back in the company's scope.
 */
async function asPersonIn<T>(
  scope: Scope | undefined,
  tx: CommandTx,
  work: (tx: CommandTx) => Promise<T>,
): Promise<T> {
  if (scope?.kind !== 'COMPANY' || scope.personId === null) {
    throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'asPerson outside COMPANY' } })
  }
  await enter(tx, { kind: 'PERSON', personId: scope.personId })
  let result: T
  try {
    result = await work(tx)
  } catch (error) {
    // biome-ignore lint/plugin: the work's own error is rethrown next; a failed restore must not replace it (C53)
    await enter(tx, scope).catch(() => undefined)
    throw error
  }
  await enter(tx, scope)
  return result
}

export function openDatabase(deps: {
  url: DatabaseUrl
  log: FailureLog
  timings?: PoolTimings
}): Database {
  const { idleTimeoutMillis, readDeadlineMs } = deps.timings ?? POOL_TIMINGS
  const pool = new pg.Pool({
    connectionString: deps.url.reveal(),
    ...POOL_LIMITS,
    idleTimeoutMillis,
  })
  function lost(error: Error): void {
    logFailure(deps.log, new Failure('DATABASE_UNAVAILABLE', { cause: error }))
  }
  // An idle connection the server drops emits here; with no listener the process dies.
  pool.on('error', lost)
  // Every checkout, a transaction's or one library query's, gets the deadline: past it the socket
  // is destroyed, so a stalled reply fails as a dropped connection does and the pool drops the client.
  const deadlines = new Map<pg.PoolClient, NodeJS.Timeout>()
  pool.on('acquire', (client) => {
    const stalled = setTimeout(() => client.connection.stream.destroy(), readDeadlineMs)
    deadlines.set(client, stalled.unref())
  })
  pool.on('release', (_error, client) => {
    clearTimeout(deadlines.get(client))
    deadlines.delete(client)
  })
  let closing: Promise<void> | undefined
  // The scope each open transaction entered, for asPerson to come back to.
  const scopes = new WeakMap<CommandTx, Scope>()

  /**
   * The connection is lost where it is lost: the pool cannot connect, or the client emits `error`,
   * which pg does for a dropped socket before it rejects the query, a stalled one included; the
   * client never returns to the pool.
   */
  async function inTransaction<R extends AnyRelations, T>(
    relations: R,
    scope: Scope | undefined,
    work: (tx: LibraryTx<R>) => Promise<T>,
    config: typeof READ | typeof WRITE,
  ): Promise<T> {
    let client: pg.PoolClient
    try {
      client = await pool.connect()
    } catch (error) {
      throw new Failure('DATABASE_UNAVAILABLE', { cause: error })
    }
    let lostWith: Error | undefined
    function onError(error: Error): void {
      lostWith = error
      lost(error)
    }
    client.on('error', onError)
    try {
      return await drizzle({ client, relations }).transaction(async (tx) => {
        if (scope === undefined) return work(tx)
        await enter(tx, scope)
        scopes.set(tx, scope)
        return work(tx)
      }, config)
    } catch (error) {
      if (lostWith === undefined) throw databaseFailure(error)
      throw new Failure('DATABASE_UNAVAILABLE', { cause: error })
    } finally {
      client.off('error', onError)
      // A refusal rolls the transaction back and the connection goes back to the pool; a lost one,
      // the deadline's included, has a destroyed socket, and pg-pool removes it on release.
      client.release()
    }
  }

  return Object.freeze({
    read: (scope, work) => inTransaction(NO_RELATIONS, scope, work, READ),
    command: (scope, work) => inTransaction(NO_RELATIONS, scope, work, WRITE),
    libraryOrm: (relations) => drizzle({ client: pool, relations }),
    libraryCommand: (relations, scope, work) => inTransaction(relations, scope, work, WRITE),
    asPerson: (tx, work) => asPersonIn(scopes.get(tx), tx, work),
    installation: (work) => inTransaction(NO_RELATIONS, undefined, work, WRITE),
    installationRead: (work) => inTransaction(NO_RELATIONS, undefined, work, READ),
    libraryInstallation: (relations, work) => inTransaction(relations, undefined, work, WRITE),
    close: () => {
      closing ??= pool.end()
      return closing
    },
  })
}

/** The pool Mastra's storage runs on: Mastra's database, under its own login (decision 0010). */
export type MastraPool = pg.Pool

/**
 * Mastra's connections hold nothing while nobody converses, as the Hub's do (data D27): the same
 * limits, and an idle connection the server drops is logged, not fatal. Mastra never closes a pool
 * it was given; its owner, `main.ts`, does.
 */
export function openMastraPool(deps: {
  url: DatabaseUrl
  log: FailureLog
  timings?: Pick<PoolTimings, 'idleTimeoutMillis'>
}): MastraPool {
  const idleTimeoutMillis = deps.timings?.idleTimeoutMillis ?? POOL_TIMINGS.idleTimeoutMillis
  const pool = new pg.Pool({
    connectionString: deps.url.reveal(),
    ...POOL_LIMITS,
    idleTimeoutMillis,
  })
  pool.on('error', (error) => {
    logFailure(deps.log, new Failure('DATABASE_UNAVAILABLE', { cause: error }))
  })
  return pool
}

const AppliedMigration = z.object({ name: z.string().nullable(), hash: z.string() })

export async function assertMigrated(database: Database): Promise<void> {
  const shipped = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER })
  const applied = await database.installation(async (tx) => {
    const table = await tx.execute(sql`select to_regclass('drizzle.__drizzle_migrations') as name`)
    if (table.rows[0]?.name == null) return []
    const rows = await tx.execute(sql`select name, hash from drizzle.__drizzle_migrations`)
    return rows.rows.map((row) => AppliedMigration.parse(row))
  })
  const hashByName = new Map(applied.map((row) => [row.name, row.hash]))
  const missing = shipped.filter((migration) => !hashByName.has(migration.name))
  if (missing.length > 0) {
    throw new Failure('DATABASE_BEHIND', { details: { missing: missing.length } })
  }
  const changed = shipped.filter((migration) => hashByName.get(migration.name) !== migration.hash)
  if (changed.length > 0) {
    throw new Failure('DATABASE_MIGRATION_CHANGED', {
      details: { changed: changed.map((migration) => migration.name).join(',') },
    })
  }
}

export const RUNTIME_LOGIN = 'hub_runtime'
/** Mastra's login, which enters only Mastra's database (decision 0010). */
export const MASTRA_LOGIN = 'mastra_runtime'

export async function assertRuntimeLogin(database: Database): Promise<void> {
  const login = await database.installation(async (tx) => {
    const rows = await tx.execute(sql`select current_user as name`)
    return z.object({ name: z.string() }).parse(rows.rows[0])
  })
  if (login.name !== RUNTIME_LOGIN) {
    throw new Failure('CONFIG_INVALID', { details: { variables: 'HUB_DATABASE_URL_FILE' } })
  }
}

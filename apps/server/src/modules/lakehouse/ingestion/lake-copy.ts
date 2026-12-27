import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeCopyState,
  PersonId,
} from '@conexus/contracts'
import {
  LAKE_COPY_TABLES_MAX,
  LAKE_FULL_READ_DEFAULT,
  LAKE_INTERVAL_DEFAULT,
} from '@conexus/contracts'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { CopyTasks, LakeStacks, LakeTables } from '../../../infra/aws/aws.ts'
import { StackName, stackName } from '../../../infra/aws/aws.ts'
import type { CommandTx, Database, Writer } from '../../../infra/database/database.ts'
import {
  transactionLock,
  violatedConstraint,
  violatedReference,
} from '../../../infra/database/database.ts'
import type { Compared, Edit, EditTx, Open } from '../../../infra/edit/edit.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { Failure } from '../../../infra/failure.ts'
import type { IdentityPorts } from '../../../platform/identity/index.ts'
import type { CopySource } from '../../connectors/index.ts'
import { refuseRemoving } from '../../connectors/index.ts'
import type { StartClock } from '../orchestration/index.ts'
import type { Ahead } from './lake-ahead.ts'
import { lookAheadWith } from './lake-ahead.ts'
import type { LakeClock } from './lake-clock.ts'
import type { TreatmentHooks } from './lake-close.ts'
import { companyScope, lakeOf } from './lake-close.ts'
import type { Declared, Wanted } from './lake-copy-plan.ts'
import { planOf, refuseListAlone, todayOf, withMarkedLists } from './lake-copy-plan.ts'
import type { Created } from './lake-copy-rows.ts'
import { copyCanonicalOf, copyLock, copyStateOf, removalListsOf } from './lake-copy-rows.ts'
import type { Plan, Row } from './lake-copy-write.ts'
import { dropCopy, writePlan } from './lake-copy-write.ts'
import { awsDown } from './lake-drop.ts'
import type { LakeRuns } from './lake-run.ts'
import { drainForExit, leavesNothing } from './lake-sweep.ts'
import { finishUnmarked, settleUnmarked } from './lake-unmark.ts'
import { lakeCopy, lakeRun, lakeTable } from './schema.ts'

const READY_STACK = new Set<string>(['CREATE_COMPLETE', 'UPDATE_COMPLETE'])
export type LakeCopyDeps = {
  database: Database
  identity: IdentityPorts
  source: CopySource
  runs: Pick<
    LakeRuns,
    'iniciarRodada' | 'closeLakeRun' | 'leavingRound' | 'starting' | 'afterAnswer'
  >
  tasks: Pick<CopyTasks, 'deleteRun' | 'stop' | 'state' | 'find' | 'progress' | 'log'>
  /** Told of a saved copy, so it reads the copies' next times again. */
  clock: Pick<LakeClock, 'wake'>
  stacks: Pick<LakeStacks, 'status'>
  tables: LakeTables
  treatable: ReadonlySet<string>
  /** The treatment ends a move left half way before a table of it is dropped. */
  treatment?: (() => Pick<TreatmentHooks, 'endMove'>) | undefined
  log: FailureLog
  /** The machine's clock; a test's own (T20). */
  now?: () => Date
  /** The clock a leave waits for its task to stop on; the machine's by default, a test's own (T20). */
  stopWait?: StartClock | undefined
}

export type Marker = Readonly<{
  person: PersonId
  companyId: CompanyId
  connectionId: ConnectionId
}>

type State = Readonly<{
  copy: { interval: string; startDate: string | null; fullRead: string } | undefined
  tables: readonly Row[]
  taken: ReadonlySet<string>
  runOpen: boolean
  /** Unmarked and not yet dropped from AWS: not marked, and their names are not free yet. */
  dropping: readonly Row[]
  lake: Awaited<ReturnType<typeof lakeOf>>
}>

async function stateOf(tx: CommandTx, at: Marker): Promise<State> {
  const [copy] = await tx
    .select({
      interval: lakeCopy.interval,
      startDate: lakeCopy.startDate,
      fullRead: lakeCopy.fullRead,
    })
    .from(lakeCopy)
    .where(eq(lakeCopy.connectionId, at.connectionId))
  const all = await tx
    .select({
      id: lakeTable.id,
      source: lakeTable.sourceTable,
      name: lakeTable.name,
      silverName: lakeTable.silverName,
      connection: lakeTable.connectionId,
      unmarkedAt: lakeTable.unmarkedAt,
    })
    .from(lakeTable)
  const [open] = await tx
    .select({ id: lakeRun.id })
    .from(lakeRun)
    .where(and(eq(lakeRun.connectionId, at.connectionId), isNull(lakeRun.endedAt)))
  return {
    copy,
    tables: all.filter((row) => row.connection === at.connectionId && row.unmarkedAt === null),
    dropping: all.filter((row) => row.connection === at.connectionId && row.unmarkedAt !== null),
    taken: new Set(
      all
        .filter((row) => row.connection !== at.connectionId)
        .flatMap((row) => [row.name, row.silverName ?? row.name])
        .map((name) => name.toLowerCase()),
    ),
    runOpen: open !== undefined,
    lake: await lakeOf(tx, at.companyId),
  }
}

function readyLake(deps: LakeCopyDeps, lake: State['lake']): NonNullable<State['lake']> {
  if (lake === null || !lake.ready || !deps.treatable.has(lake.template))
    throw new Failure('COPY_LAKE_NOT_READY')
  return lake
}

/** A table is not marked on a source the last reading proved the copy cannot read. */
async function refuseNotServed(ahead: Ahead): Promise<void> {
  const { read } = await ahead.columns()
  if (read.kind === 'NOT_SERVED') throw new Failure('COPY_SOURCE_NOT_SERVED')
}

/** The lake's stack as AWS answers for it, asked before the write's transaction opens (data D22). */
async function ensureStack(
  deps: LakeCopyDeps,
  at: Marker,
  found: State['lake'],
  ahead: Ahead['stack'],
) {
  const lake = readyLake(deps, found)
  const name = StackName.parse(stackName(lake.lakeId))
  const status =
    ahead?.name === name ? await ahead.status : await deps.stacks.status(lake.where, name)
  if (status.kind === 'NO_ANSWER') return awsDown(deps.log, at, 'DescribeStacks', status)
  if (status.kind === 'REFUSED' || !READY_STACK.has(status.value)) {
    deps.log.info({ companyId: at.companyId, connectionId: at.connectionId }, 'COPY_LAKE_NOT_READY')
    throw new Failure('COPY_LAKE_NOT_READY')
  }
}

/** A name another of the company's tables holds, and a connection gone meanwhile, as a person reads them. */
async function refusedIfTaken<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const taken = violatedConstraint(error)
    if (taken === 'lake_table_name_key' || taken === 'lake_table_silver_name_key')
      throw new Failure('COPY_NAME_TAKEN', { cause: error })
    if (violatedReference(error) === 'lake_copy_connection_fkey')
      throw new Failure('NOT_FOUND', { details: { reason: 'CONNECTION' }, cause: error })
    throw error
  }
}

async function written(
  tx: EditTx,
  at: Marker,
  plan: Plan,
  state: State,
  write: Readonly<{ connector: ConnectorId; created: Created }>,
) {
  const held = state.tables.length + plan.add.length
  if (held === plan.remove.length && state.lake !== null && state.copy !== undefined)
    await leavesNothing(tx, at.connectionId)
  // With a table to drop the copy stays until the drop is done, which takes it (`finishUnmarked`).
  if (held === 0 && state.dropping.length === 0) return dropCopy(tx, at.connectionId, state.copy)
  const { connector, created } = write
  await writePlan(tx, { at, plan, existing: state.copy, connector, created })
}

/**
 * A save that marks a table of the account asks the source for the account's tables, which the
 * connection does not list until marked: nothing of them is kept. Before the transaction (D22).
 */
async function accountListing(
  deps: LakeCopyDeps,
  at: Marker,
  found: Declared,
  { already, next }: Readonly<{ already: boolean; next: Pick<LakeCopyState, 'tables'> }>,
): Promise<Declared> {
  const wanted = next.tables
  if (already || found.account !== true) return found
  const known = new Set(found.tables.map(({ source }) => source))
  if (wanted.every(({ source }) => known.has(source))) return found
  const read = await deps.source.columns(at, { marked: [], onlyMarked: false })
  if (read.kind === 'NOT_SERVED') throw new Failure('COPY_SOURCE_NOT_SERVED')
  if (read.kind !== 'READ') throw new Failure('COPY_SOURCE_UNANSWERED')
  const tables = (read.tables ?? []).filter(({ source }) => !known.has(source))
  return { ...found, tables: [...found.tables, ...tables] }
}

/** The unmarked tables, noted on their rows: `finishUnmarked` drops them once this commits. */
async function noteUnmarked(tx: CommandTx, state: State, plan: Plan) {
  // Marked again before its drop: that drop waits for the open round, so this save does too.
  const stillDropping = new Set(state.dropping.map((row) => row.source))
  if (plan.add.some((table) => stillDropping.has(table.source)))
    throw new Failure('COPY_MARK_AGAIN_RUN_OPEN')
  if (plan.remove.length === 0) return
  if (state.runOpen) throw new Failure('COPY_RUN_OPEN')
  const ids = plan.remove.map((row) => row.id)
  await tx
    .update(lakeTable)
    .set({ unmarkedAt: sql`statement_timestamp()`, rows: null, bytes: null })
    .where(inArray(lakeTable.id, ids))
}

/**
 * What a committed save unmarked, dropped as the company's: the save already stands, so a role
 * taken from its author since then refuses nothing.
 */
async function dropCommitted(deps: LakeCopyDeps, at: Marker) {
  const scope = companyScope(at.companyId)
  const door: Open = (work) => deps.database.command(scope, work)
  await settleUnmarked(deps, door, at, deps.runs.starting)
}

/**
 * The round of the tables a save created. With a round already open, this one starts only if that
 * one's task turns out dead, which AWS is asked: the answer does not wait for it, and the screen
 * follows the open round (card #2423).
 */
async function startBorn(
  deps: LakeCopyDeps,
  at: Marker,
  born: readonly string[],
  openRound: boolean,
) {
  if (born.length === 0) return
  const start = deps.runs.iniciarRodada(
    ...([companyScope(at.companyId), at.connectionId, 'NOW'] as const),
    ...([{ whole: false, only: born }, undefined, at.person] as const),
  )
  if (openRound)
    deps.runs.afterAnswer(start, { companyId: at.companyId, connectionId: at.connectionId })
  else await start
}

/** A save that leaves no table drains before its transaction, and never from a stale screen. */
async function drainBeforeLeaving(
  deps: LakeCopyDeps,
  { at, door }: Readonly<{ at: Marker; door: Open }>,
  checked: Readonly<{ already: boolean; next: Readonly<{ tables: readonly unknown[] }> }>,
) {
  if (checked.already || checked.next.tables.length > 0) return
  await drainForExit(deps, {
    door,
    companyId: at.companyId,
    connection: at.connectionId,
    skip: deps.runs.starting,
  })
}

/**
 * Writes a connection's copy through the common piece of an edit, in one transaction that holds the
 * person's role (security S8): under the copy's lock, the saved copy compared with what the author
 * saw, the request checked, then the copy, its rows, the unmarked ones noted to be dropped, and,
 * on a new interval, its next time (none under MANUAL), and, on a new interval or whole read, its
 * next whole read; after it, the drop, the clock told and, if a table was born, one round of the born
 * tables alone. Changing only the date or the interval starts nothing. A save of what already stands
 * writes nothing. The last table unmarked takes the copy and its next time, once no parameter of its
 * rounds is left in AWS: they are deleted before that transaction. The source is asked here only for
 * an account's own tables (`accountListing`): the round that is born reads the new tables' columns,
 * and a source the copy cannot read is refused by what the last reading kept (card #2423).
 */
export function createLakeCopy(deps: LakeCopyDeps) {
  const now = deps.now ?? (() => new Date())
  return Object.freeze({
    ahead: lookAheadWith(deps), // the save's admission, before the source is asked anything
    async set(
      at: Marker,
      edit: Edit<LakeCopyState>,
      { found, ahead }: Readonly<{ found: Declared; ahead: Ahead }>,
    ): Promise<Compared<boolean>> {
      const who = { personId: at.person, companyId: at.companyId }
      const lists = removalListsOf(found.tables)
      const open: Open = (work) => deps.identity.commandAs(who, 'manageCopies', work)
      let standing: State | undefined
      const looked = {
        lock: async (tx: CommandTx) => {
          await transactionLock(tx, copyLock(at.connectionId))
          await finishUnmarked(deps, tx, at)
        },
        read: async (tx: CommandTx) => {
          standing = await stateOf(tx, at)
          return copyStateOf(standing.copy, standing.tables, found.uncopyable !== undefined)
        },
        canonical: copyCanonicalOf(lists),
      }
      // In a transaction of its own: a refusal below rolls back, and the drop must not go with it.
      if (ahead.dropping) await settleUnmarked(deps, open, at, deps.runs.starting)
      const checked = await edit.check(open, looked)
      const marked = new Set(standing?.tables.map((row) => row.source))
      if (!checked.already && checked.next.tables.some((table) => !marked.has(table.source))) {
        await refuseNotServed(ahead)
        await ensureStack(deps, at, standing?.lake ?? null, ahead.stack)
      }
      await drainBeforeLeaving(deps, { at, door: open }, checked)
      const offered = await accountListing(deps, at, found, checked)
      const wrote: { born: readonly string[]; unmarked: boolean } = { born: [], unmarked: false }
      const done = await refusedIfTaken(() =>
        edit.commit(open, {
          ...looked,
          valid: (_next, changed) => {
            if ((changed.tables?.length ?? 0) > LAKE_COPY_TABLES_MAX)
              throw new Failure('REQUEST_MALFORMED', { details: { reason: 'TOO_MANY_TABLES' } })
          },
          write: async (tx, next) => {
            if (standing === undefined) throw new Failure('INTERNAL_UNEXPECTED')
            const wanted: Wanted = {
              tables: withMarkedLists(lists, standing.tables, next.tables),
              interval: next.interval ?? LAKE_INTERVAL_DEFAULT,
              startDate: next.startDate,
              fullRead: next.fullRead ?? LAKE_FULL_READ_DEFAULT,
            }
            const plan = planOf(deps.source, standing, offered, wanted, todayOf(now()))
            refuseListAlone(lists, edit.sent)
            if (plan.add.length > 0) readyLake(deps, standing.lake)
            await noteUnmarked(tx, standing, plan)
            await written(tx, at, plan, standing, {
              connector: found.connector,
              created: { at: now(), by: at.person },
            })
            wrote.born = plan.add.map((table) => table.name)
            wrote.unmarked = plan.remove.length > 0
            // Last: it holds the connection's row, which a key's renewal above writes.
            await refuseRemoving(tx, at)
            return true
          },
          already: async () => {
            refuseListAlone(lists, edit.sent)
            return false
          },
        }),
      )
      if (wrote.unmarked) await dropCommitted(deps, at)
      if (done.answer) void deps.clock.wake()
      await startBorn(deps, at, wrote.born, standing?.runOpen === true)
      return done
    },
  })
}

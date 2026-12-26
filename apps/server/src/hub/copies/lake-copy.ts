import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeCopyState,
  PersonId,
} from '@conexus/hub-api'
import {
  LAKE_COPY_TABLES_MAX,
  LAKE_FULL_READ_DEFAULT,
  LAKE_INTERVAL_DEFAULT,
} from '@conexus/hub-api'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { CopyTasks, LakeStacks, LakeTables } from '../../platform/aws.ts'
import { StackName, stackName } from '../../platform/aws.ts'
import type { CommandTx, Database } from '../../platform/database.ts'
import { transactionLock, violatedConstraint, violatedReference } from '../../platform/database.ts'
import type { Compared, Edit, EditTx, Open } from '../../platform/edit.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import type { CopyColumn, CopySource } from '../connectors/public.ts'
import { refuseRemoving } from '../connectors/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { StartClock } from '../runs/public.ts'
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
import { lakeCopy, lakeRun, lakeTable } from './tables.ts'

const READY_STACK = new Set<string>(['CREATE_COMPLETE', 'UPDATE_COMPLETE'])
export type LakeCopyDeps = {
  database: Database
  identity: IdentityPorts
  source: CopySource
  runs: Pick<LakeRuns, 'iniciarRodada' | 'closeLakeRun' | 'leavingRound' | 'starting'>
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

async function ensureReady(deps: LakeCopyDeps, at: Marker, lake: State['lake']) {
  if (lake === null || !lake.ready || !deps.treatable.has(lake.template))
    throw new Failure('COPY_LAKE_NOT_READY')
  const status = await deps.stacks.status(lake.where, StackName.parse(stackName(lake.lakeId)))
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
  write: Readonly<{
    columns: ReadonlyMap<string, readonly CopyColumn[]>
    connector: ConnectorId
    created: Created
  }>,
) {
  const held = state.tables.length + plan.add.length
  if (held === plan.remove.length && state.lake !== null && state.copy !== undefined)
    await leavesNothing(tx, at.connectionId)
  // With a table to drop the copy stays until the drop is done, which takes it (`finishUnmarked`).
  if (held === 0 && state.dropping.length === 0) return dropCopy(tx, at.connectionId, state.copy)
  const existing = state.copy
  await writePlan(
    tx,
    { at, plan, existing, connector: write.connector, created: write.created },
    write.columns,
  )
}

/** The columns of the tables the plan marks; a source the copy cannot read takes none. */
async function dictionaryOf(deps: LakeCopyDeps, at: Marker, plan: Plan) {
  const none = new Map<string, readonly CopyColumn[]>()
  if (plan.add.length === 0) return none
  const read = await deps.source.columns(at)
  if (read.kind === 'NOT_SERVED') throw new Failure('COPY_SOURCE_NOT_SERVED')
  return read.kind === 'READ' ? read.columns : none
}

/** The unmarked tables, noted on their rows: `finishUnmarked` drops them once this commits. */
async function noteUnmarked(tx: CommandTx, state: State, plan: Plan) {
  // Marked again before its drop: that drop waits for the open round, so this save does too.
  const stillDropping = new Set(state.dropping.map((row) => row.source))
  if (plan.add.some((table) => stillDropping.has(table.source))) throw new Failure('COPY_RUN_OPEN')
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
 * saw, the request checked, the dictionary read for what it marks, then the copy, its rows, the
 * unmarked ones noted to be dropped, and, on a new interval, its next time (none under MANUAL), and, on a new interval or whole
 * read, its next whole read; after it, the clock told and, if a table was born, one round that reads
 * only it whole. Changing only the date or the interval starts nothing. A save of what already stands
 * writes nothing. The last table unmarked takes the copy and its next time, once no parameter of its
 * rounds is left in AWS: they are deleted before that transaction.
 */
export function createLakeCopy(deps: LakeCopyDeps) {
  const now = deps.now ?? (() => new Date())
  return Object.freeze({
    async set(at: Marker, edit: Edit<LakeCopyState>, found: Declared): Promise<Compared<boolean>> {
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
      async function finished() {
        await settleUnmarked(deps, open, at, deps.runs.starting)
      }
      await finished()
      await drainBeforeLeaving(deps, { at, door: open }, await edit.check(open, looked))
      let born = false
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
            const plan = planOf(deps.source, standing, found, wanted, todayOf(now()))
            refuseListAlone(lists, edit.sent)
            if (plan.add.length > 0) await ensureReady(deps, at, standing.lake)
            const columns = await dictionaryOf(deps, at, plan)
            await noteUnmarked(tx, standing, plan)
            await written(tx, at, plan, standing, {
              columns,
              connector: found.connector,
              created: { at: now(), by: at.person },
            })
            born = plan.add.length > 0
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
      await dropCommitted(deps, at)
      if (done.answer) void deps.clock.wake()
      if (born)
        await deps.runs.iniciarRodada(
          ...([companyScope(at.companyId), at.connectionId, 'NOW', undefined] as const),
          ...([undefined, at.person] as const),
        )
      return done
    },
  })
}

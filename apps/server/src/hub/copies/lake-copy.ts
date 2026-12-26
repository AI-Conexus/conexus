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
import { and, eq, isNull } from 'drizzle-orm'
import type { AwsAnswer, CopyTasks, LakeStacks, LakeTables } from '../../platform/aws.ts'
import { StackName, stackName } from '../../platform/aws.ts'
import type { CommandTx, Database } from '../../platform/database.ts'
import { transactionLock, violatedConstraint, violatedReference } from '../../platform/database.ts'
import type { Compared, Edit, EditTx, Open } from '../../platform/edit.ts'
import type { FailureLog, Scalar } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import type { LakeArea } from '../../platform/lake-areas.ts'
import type { CopySource } from '../connectors/public.ts'
import { refuseRemoving } from '../connectors/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { StartClock } from '../runs/public.ts'
import type { LakeClock } from './lake-clock.ts'
import { companyScope, lakeOf } from './lake-close.ts'
import type { Declared, Wanted } from './lake-copy-plan.ts'
import { planOf, refuseListAlone, todayOf, withMarkedLists } from './lake-copy-plan.ts'
import type { Created } from './lake-copy-rows.ts'
import { copyCanonicalOf, copyLock, copyStateOf, removalListsOf } from './lake-copy-rows.ts'
import type { Plan, Row } from './lake-copy-write.ts'
import { dropCopy, writePlan } from './lake-copy-write.ts'
import type { LakeRuns } from './lake-run.ts'
import { drainForExit, leavesNothing } from './lake-sweep.ts'
import { lakeCopy, lakeRun, lakeTable } from './tables.ts'

const READY_STACK = new Set<string>(['CREATE_COMPLETE', 'UPDATE_COMPLETE'])
/** The areas that hold a table of a copy's name: the copy's two and its treated one. */
const AREAS_OF_A_COPY = ['raw', 'bronze', 'silver'] as const satisfies readonly LakeArea[]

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
    })
    .from(lakeTable)
  const [open] = await tx
    .select({ id: lakeRun.id })
    .from(lakeRun)
    .where(and(eq(lakeRun.connectionId, at.connectionId), isNull(lakeRun.endedAt)))
  return {
    copy,
    tables: all.filter((row) => row.connection === at.connectionId),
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

export function awsDown(
  log: FailureLog,
  at: Pick<Marker, 'companyId'> & Partial<Pick<Marker, 'connectionId'>>,
  call: string,
  answer: AwsAnswer<unknown>,
): never {
  const said: Record<string, Scalar> = { companyId: at.companyId, call, answer: answer.kind }
  if (at.connectionId !== undefined) said.connectionId = at.connectionId
  log.error(
    answer.kind === 'REFUSED' ? { ...said, code: answer.code } : said,
    'COPY_AWS_UNAVAILABLE',
  )
  throw new Failure('COPY_AWS_UNAVAILABLE')
}

function readyLake(deps: LakeCopyDeps, lake: State['lake']): NonNullable<State['lake']> {
  if (lake === null || !lake.ready || !deps.treatable.has(lake.template))
    throw new Failure('COPY_LAKE_NOT_READY')
  return lake
}

/** A table is not marked on a source the last reading proved the copy cannot read. */
async function refuseNotServed(deps: LakeCopyDeps, at: Marker): Promise<void> {
  const { read } = await deps.source.storedColumns(at)
  if (read.kind === 'NOT_SERVED') throw new Failure('COPY_SOURCE_NOT_SERVED')
}

/** The lake's stack as AWS answers for it, asked before the write's transaction opens (data D22). */
async function ensureStack(deps: LakeCopyDeps, at: Marker, found: State['lake']) {
  const lake = readyLake(deps, found)
  const status = await deps.stacks.status(lake.where, StackName.parse(stackName(lake.lakeId)))
  if (status.kind === 'NO_ANSWER') return awsDown(deps.log, at, 'DescribeStacks', status)
  if (status.kind === 'REFUSED' || !READY_STACK.has(status.value)) {
    deps.log.info({ companyId: at.companyId, connectionId: at.connectionId }, 'COPY_LAKE_NOT_READY')
    throw new Failure('COPY_LAKE_NOT_READY')
  }
}

/**
 * An unmarked table's three areas and its stopping point, the AWS first and the row after: a table
 * or a point AWS does not have counts as gone, so a repeat ends what an interrupted one began.
 * Nothing is dropped under an open round.
 */
export async function dropTables(
  deps: Pick<LakeCopyDeps, 'tables' | 'log'>,
  at: Pick<Marker, 'companyId' | 'connectionId'>,
  lake: NonNullable<State['lake']>,
  removed: readonly Pick<Row, 'name' | 'silverName'>[],
) {
  for (const { name, silverName } of removed) {
    for (const namespace of AREAS_OF_A_COPY) {
      const table = { namespace, name: namespace === 'silver' ? (silverName ?? name) : name }
      const answer = await deps.tables.drop(lake.where, lake.lakeId, table)
      if (answer.kind !== 'DONE') awsDown(deps.log, at, 'DeleteTable', answer)
    }
    const point = await deps.tables.forget(lake.where, at.connectionId, name)
    if (point.kind !== 'DONE') awsDown(deps.log, at, 'ForgetStoppingPoint', point)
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
  const kept = state.tables.length - plan.remove.length + plan.add.length
  if (kept === 0) {
    if (state.lake !== null && state.copy !== undefined) await leavesNothing(tx, at.connectionId)
    return dropCopy(tx, at.connectionId, state.copy)
  }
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

async function dropUnmarked(deps: LakeCopyDeps, at: Marker, state: State, plan: Plan) {
  if (plan.remove.length === 0) return
  if (state.runOpen) throw new Failure('COPY_RUN_OPEN')
  if (state.lake !== null) await dropTables(deps, at, state.lake, plan.remove)
}

/**
 * Writes a connection's copy through the common piece of an edit, in one transaction that holds the
 * person's role (security S8): under the copy's lock, the saved copy compared with what the author
 * saw, the request checked, the unmarked tables dropped in AWS, then the copy,
 * its rows and, on a new interval, its next time (none under MANUAL), and, on a new interval or whole
 * read, its next whole read; after it, the clock told and, if a table was born, one round of the born
 * tables alone. Changing only the date or the interval starts nothing. A save of what already stands
 * writes nothing. The last table unmarked takes the copy and its next time, once no parameter of its
 * rounds is left in AWS: they are deleted before that transaction. The source is asked here only for
 * an account's own tables (`accountListing`): the round that is born reads the new tables' columns,
 * and a source the copy cannot read is refused by what the last reading kept (card #2423).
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
        lock: (tx: CommandTx) => transactionLock(tx, copyLock(at.connectionId)),
        read: async (tx: CommandTx) => {
          standing = await stateOf(tx, at)
          return copyStateOf(standing.copy, standing.tables, found.uncopyable !== undefined)
        },
        canonical: copyCanonicalOf(lists),
      }
      // A save that leaves no table drains before its transaction, and never from a stale screen.
      const checked = await edit.check(open, looked)
      const marked = new Set(standing?.tables.map((row) => row.source))
      if (!checked.already && checked.next.tables.some((table) => !marked.has(table.source))) {
        await refuseNotServed(deps, at)
        await ensureStack(deps, at, standing?.lake ?? null)
      }
      if (!checked.already && checked.next.tables.length === 0)
        await drainForExit(deps, {
          door: open,
          companyId: at.companyId,
          connection: at.connectionId,
          skip: deps.runs.starting,
        })
      const offered = await accountListing(deps, at, found, checked)
      let born: readonly string[] = []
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
            await dropUnmarked(deps, at, standing, plan)
            await written(tx, at, plan, standing, {
              connector: found.connector,
              created: { at: now(), by: at.person },
            })
            born = plan.add.map((table) => table.name)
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
      if (done.answer) void deps.clock.wake()
      if (born.length > 0)
        await deps.runs.iniciarRodada(
          ...([companyScope(at.companyId), at.connectionId, 'NOW'] as const),
          ...([{ whole: false, only: born }, undefined, at.person] as const),
        )
      return done
    },
  })
}

import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeCopyState,
  LakeFullRead,
  LakeInterval,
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
import type { Compared, Edit, EditTx, Open, Sent } from '../../platform/edit.ts'
import type { FailureLog, Scalar } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import type { LakeArea } from '../../platform/lake-areas.ts'
import type { CopyColumn, CopySource, CopyTable } from '../connectors/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { StartClock } from '../runs/public.ts'
import type { LakeClock } from './lake-clock.ts'
import { companyScope, lakeOf } from './lake-close.ts'
import type { Added, Created } from './lake-copy-rows.ts'
import { copyCanonicalOf, copyLock, copyStateOf, removalListsOf } from './lake-copy-rows.ts'
import type { Plan, Row } from './lake-copy-write.ts'
import { dropCopy, writePlan } from './lake-copy-write.ts'
import { COPY_TIMEZONE } from './lake-due.ts'
import { listsFor } from './lake-lists.ts'
import type { LakeRuns } from './lake-run.ts'
import { drainForExit, leavesNothing } from './lake-sweep.ts'
import { lakeCopy, lakeRun, lakeTable } from './tables.ts'

const TODAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: COPY_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

function todayOf(now: Date): string {
  return TODAY.format(now)
}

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

/** The connection a copy is written for: its connector, name and the tables the kit declares for it. */
type Declared = Readonly<{
  connector: ConnectorId
  name: string
  tables: readonly CopyTable[]
  /** A database's only. */
  uncopyable?: readonly string[]
}>
/** What a save writes of the copy, with every part chosen. */
type Wanted = Readonly<{
  tables: readonly Readonly<{ source: string; name: string }>[]
  interval: LakeInterval
  startDate: string | null
  fullRead: LakeFullRead
}>
function tableOf(
  rule: Pick<CopySource, 'nameIsValid'>,
  found: Declared,
  declared: ReadonlyMap<string, CopyTable>,
  marked: ReadonlyMap<string, Row>,
  sources: Set<string>,
  { source, name }: Wanted['tables'][number],
): Added | undefined {
  // A table already marked stays one, even when the kit no longer declares it.
  const own = marked.get(source)
  const declaration = declared.get(source)
  if (own === undefined && declaration === undefined) throw new Failure('COPY_TABLE_NOT_DECLARED')
  if (sources.has(source))
    throw new Failure('REQUEST_MALFORMED', { details: { reason: 'DUPLICATE' } })
  sources.add(source)
  if (!rule.nameIsValid(found.connector, name)) throw new Failure('COPY_NAME_INVALID')
  if (own !== undefined && own.name !== name) throw new Failure('COPY_NAME_FIXED')
  return own === undefined && declaration !== undefined ? { declaration, source, name } : undefined
}

function claim(names: Set<string>, name: string): void {
  if (names.has(name.toLowerCase())) throw new Failure('COPY_NAME_TAKEN')
  names.add(name.toLowerCase())
}

/**
 * A removal list goes with its table: marked with it, and out of the lake with it.
 */
function paired(
  rule: Pick<CopySource, 'suggestedName'>,
  state: State,
  found: Declared,
  asked: Readonly<{ add: readonly Added[]; sources: ReadonlySet<string> }>,
): Pick<Plan, 'add' | 'remove'> {
  const marked = new Set(state.tables.map((row) => row.source))
  const leaving = new Set([...marked].filter((source) => !asked.sources.has(source)))
  const lists = found.tables.filter((table) => table.removesFrom !== null)
  const orphaned = new Set(
    lists.filter((list) => leaving.has(list.removesFrom ?? '')).map((list) => list.source),
  )
  const add = asked.add.filter((table) => !orphaned.has(table.source))
  const names = new Set([...state.taken, ...state.tables.map((row) => row.name.toLowerCase())])
  for (const { name } of add) names.add(name.toLowerCase())
  const marking = new Set(add.map((table) => table.source))
  const held = new Set([...marked, ...asked.sources])
  return {
    add: [...add, ...listsFor(rule, found, { marking, held, names })],
    remove: state.tables.filter((row) => leaving.has(row.source) || orphaned.has(row.source)),
  }
}

function planOf(
  rule: Pick<CopySource, 'nameIsValid' | 'suggestedName'>,
  state: State,
  found: Declared,
  body: Wanted,
  today: string,
): Plan {
  if (body.startDate !== null && body.startDate > today)
    throw new Failure('COPY_START_DATE_INVALID')
  const declared = new Map(found.tables.map((table) => [table.source, table]))
  const marked = new Map(state.tables.map((row) => [row.source, row]))
  const sources = new Set<string>()
  const names = new Set<string>()
  const add: Added[] = []
  for (const entry of body.tables) {
    const added = tableOf(rule, found, declared, marked, sources, entry)
    if (added !== undefined) add.push(added)
    claim(names, entry.name)
  }
  for (const { name } of add)
    if (state.taken.has(name.toLowerCase())) throw new Failure('COPY_NAME_TAKEN')
  const plan = paired(rule, state, found, { add, sources })
  const { interval, startDate, fullRead } = body
  return { ...plan, interval, startDate, fullRead }
}

/**
 * A marked list taken out or renamed while its table stays is refused, for what the source removes
 * would then stay in the lake. Read from what was sent: the compared form leaves the list out.
 */
function refuseListAlone(
  lists: ReadonlyMap<string, string>,
  { from, set }: Sent<LakeCopyState>,
): void {
  const seen = new Map(from.tables?.map(({ source, name }) => [source, name]))
  const wanted = new Map(set.tables?.map(({ source, name }) => [source, name]))
  for (const [source, name] of seen) {
    const table = lists.get(source)
    if (table === undefined || !seen.has(table) || !wanted.has(table)) continue
    const now = wanted.get(source)
    if (now === undefined)
      throw new Failure('REQUEST_MALFORMED', { details: { reason: 'LIST_OF_MARKED_TABLE' } })
    if (now !== name) throw new Failure('COPY_NAME_FIXED')
  }
}

/** The marked tables a save keeps: the wanted ones and each marked list whose table stays. */
function withMarkedLists(
  lists: ReadonlyMap<string, string>,
  marked: readonly Row[],
  wanted: LakeCopyState['tables'],
): Wanted['tables'] {
  const kept = new Set(wanted.map(({ source }) => source))
  const held = marked.filter(({ source }) => !kept.has(source) && kept.has(lists.get(source) ?? ''))
  return [...wanted, ...held.map(({ source, name }) => ({ source, name }))]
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
  write: Readonly<{
    columns: ReadonlyMap<string, readonly CopyColumn[]>
    connector: ConnectorId
    created: Created
  }>,
) {
  const kept = state.tables.length - plan.remove.length + plan.add.length
  if (kept === 0) {
    if (state.lake !== null && state.copy !== undefined) await leavesNothing(tx, at.connectionId)
    return dropCopy(tx, at.connectionId, state.copy)
  }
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

async function dropUnmarked(deps: LakeCopyDeps, at: Marker, state: State, plan: Plan) {
  if (plan.remove.length === 0) return
  if (state.runOpen) throw new Failure('COPY_RUN_OPEN')
  if (state.lake !== null) await dropTables(deps, at, state.lake, plan.remove)
}

/**
 * Writes a connection's copy through the common piece of an edit, in one transaction that holds the
 * person's role (security S8): under the copy's lock, the saved copy compared with what the author
 * saw, the request checked, the dictionary read for what it marks (before anything is dropped, so a
 * refusal leaves AWS and the copy as they were), the unmarked tables dropped in AWS, then the copy,
 * its rows and, on a new interval, its next time (none under MANUAL), and, on a new interval or whole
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
        lock: (tx: CommandTx) => transactionLock(tx, copyLock(at.connectionId)),
        read: async (tx: CommandTx) => {
          standing = await stateOf(tx, at)
          return copyStateOf(standing.copy, standing.tables, found.uncopyable !== undefined)
        },
        canonical: copyCanonicalOf(lists),
      }
      // Unmarking everything drains before its transaction, and never from a stale screen.
      if (edit.sent.set.tables?.length === 0 && !(await edit.check(open, looked)).already)
        await drainForExit(deps, {
          door: open,
          companyId: at.companyId,
          connection: at.connectionId,
          skip: deps.runs.starting,
        })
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
            await dropUnmarked(deps, at, standing, plan)
            await written(tx, at, plan, standing, {
              columns,
              connector: found.connector,
              created: { at: now(), by: at.person },
            })
            born = plan.add.length > 0
            return true
          },
          already: async () => {
            refuseListAlone(lists, edit.sent)
            return false
          },
        }),
      )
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

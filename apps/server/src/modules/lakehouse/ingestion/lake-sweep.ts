import type { CompanyId } from '@conexus/contracts'
import { ConnectionId, LakeRunId } from '@conexus/contracts'
import { and, desc, eq, isNotNull, isNull, notInArray } from 'drizzle-orm'
import type { CopyTasks, Where } from '../../../infra/aws/aws.ts'
import type { CommandTx, Database, ReadTx } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { Failure } from '../../../infra/failure.ts'
import type { StartClock } from '../orchestration/index.ts'
import { MACHINE_CLOCK, staleSince, sweep } from '../orchestration/index.ts'
import type { CloseDeps, CompanyScope } from './lake-close.ts'
import { closeLakeRun, companyScope, deleteParameter, lakeOf, stoppedEnd } from './lake-close.ts'
import { lakeCopy, lakeRun } from './schema.ts'

const LOST = {
  end: { kind: 'ERROR', code: 'COPY_TASK_LOST', table: null, system: null },
  tables: [],
  cause: 'SWEEP',
} as const

export type SweepDeps = {
  database: Database
  tasks: CopyTasks
  log: FailureLog
  source: CloseDeps['source']
}

/** What deleting a left parameter needs. */
export type DrainDeps = Readonly<{ tasks: Pick<CopyTasks, 'deleteRun'>; log: FailureLog }>

type Sweeping = Readonly<{
  at: CompanyScope
  connection: ConnectionId
  where: Where | null
  starting: ReadonlySet<string>
}>

/** How many left parameters a start's pass deletes: AWS takes 3 `DeleteParameter` a second. */
const SWEPT_PER_ROUND = 3
const PAGE = 10
/**
 * How long an exit of a copy deletes before it answers: the screen gives up at 10 s
 * (`@conexus/client`), and the rest of the request needs the other half.
 */
export const DRAIN_MS = 5_000

type ReadDoor = <T>(work: (tx: ReadTx) => Promise<T>) => Promise<T>
export type WriteDoor = <T>(work: (tx: CommandTx) => Promise<T>) => Promise<T>

/** The connection's closed rounds whose parameter may still be in AWS, the newest first. */
function markedOf(
  tx: ReadTx,
  connection: ConnectionId,
  a: Readonly<{ skip: ReadonlySet<string>; limit: number }>,
) {
  return tx
    .select({ id: lakeRun.id })
    .from(lakeRun)
    .where(
      and(
        eq(lakeRun.connectionId, connection),
        eq(lakeRun.parameterLeft, true),
        isNotNull(lakeRun.endedAt),
        a.skip.size === 0 ? undefined : notInArray(lakeRun.id, [...a.skip]),
      ),
    )
    .orderBy(desc(lakeRun.endedAt))
    .limit(a.limit)
}

type Drain = Readonly<{
  /** Reads the marked rounds. */
  read: ReadDoor
  /** Clears one mark, in a commit of its own, so an interrupted drain keeps what it did. */
  write: WriteDoor
  companyId: CompanyId
  connection: ConnectionId
  where: Where
  /**
   * The rounds whose start is still in this Hub's line: it writes the parameter again after a close,
   * so their mark stays.
   */
  skip: ReadonlySet<string>
  limit?: number
  /** The machine's instant past which no other delete begins. */
  until?: number
  /** Awaited before each delete: the wait of a pass that leaves AWS's pace to others. */
  pace?: () => Promise<void>
}>

/**
 * The parameters the connection's closed rounds left in AWS, deleted one by one, each mark cleared
 * once AWS confirms its delete: `CLEAN` when none is left but the skipped, `LEFT` at the first
 * delete AWS did not confirm, `MORE` at the limit or the deadline.
 */
export async function drainMarked(deps: DrainDeps, a: Drain): Promise<'CLEAN' | 'LEFT' | 'MORE'> {
  let room = a.limit ?? Number.POSITIVE_INFINITY
  for (;;) {
    const page = { skip: a.skip, limit: PAGE }
    const marked = await a.read((tx) => markedOf(tx, a.connection, page))
    if (marked.length === 0) return 'CLEAN'
    for (const round of marked) {
      if (room === 0 || MACHINE_CLOCK.now() >= (a.until ?? Number.POSITIVE_INFINITY)) return 'MORE'
      room -= 1
      await a.pace?.()
      const runId = LakeRunId.parse(round.id)
      const fields = { companyId: a.companyId, connectionId: a.connection, runId }
      if ((await deleteParameter(deps, a.where, fields)) === 'LEFT') return 'LEFT'
      await a.write((tx) =>
        tx.update(lakeRun).set({ parameterLeft: false }).where(eq(lakeRun.id, runId)),
      )
    }
  }
}

/** Between two deletes of the start's pass: AWS takes 3 a second, and the closes need one. */
const START_PACE_MS = 500

type StartPass = Readonly<{
  database: Database
  companies: () => Promise<readonly CompanyId[]>
  skip: ReadonlySet<string>
  clock: StartClock
}>

/**
 * The Hub's start deletes every parameter the closed rounds of every company left, one each
 * `START_PACE_MS`, so no person waits on that backlog. Once: no timer runs it again (data D27). A
 * connection whose delete AWS does not confirm waits for its next start.
 */
export async function drainOnStart(deps: DrainDeps, a: StartPass): Promise<void> {
  let deleted = false
  async function pace() {
    if (deleted) await a.clock.sleep(START_PACE_MS)
    deleted = true
  }
  for (const companyId of await a.companies()) {
    const scope = companyScope(companyId)
    const { lake, left } = await a.database.read(scope, async (tx) => ({
      lake: await lakeOf(tx, companyId),
      left: await tx
        .selectDistinct({ connectionId: lakeRun.connectionId })
        .from(lakeRun)
        .where(and(eq(lakeRun.parameterLeft, true), isNotNull(lakeRun.endedAt))),
    }))
    if (lake === null) continue
    for (const { connectionId } of left) {
      await drainMarked(deps, {
        read: (work) => a.database.read(scope, work),
        write: (work) => a.database.command(scope, work),
        companyId,
        connection: ConnectionId.parse(connectionId),
        where: lake.where,
        skip: a.skip,
        pace,
      })
    }
  }
}

type Exit = Readonly<{
  /** The person's own door: each page and each mark is admitted again (security S7). */
  door: WriteDoor
  companyId: CompanyId
  connection: ConnectionId
  skip: ReadonlySet<string>
}>

/**
 * What an exit of a copy deletes before the transaction that takes it, since AWS's pace does not fit
 * inside one: for at most `DRAIN_MS`, then `COPY_AWS_UNAVAILABLE`, and a repeat goes on from where
 * it stopped.
 */
export async function drainForExit(deps: DrainDeps, a: Exit): Promise<void> {
  const lake = await a.door((tx) => lakeOf(tx, a.companyId))
  if (lake === null) return
  const { door, ...of } = a
  const until = MACHINE_CLOCK.now() + DRAIN_MS
  const drained = await drainMarked(deps, {
    ...{ ...of, read: door, write: door, where: lake.where, until },
  })
  if (drained !== 'CLEAN') throw new Failure('COPY_AWS_UNAVAILABLE')
}

/**
 * The last word before a copy's rows go, in the transaction that takes them: the copy locked, so no
 * round opens meanwhile, and none of its rounds still marked, open or closed; else
 * `COPY_AWS_UNAVAILABLE` and the transaction is undone.
 */
export async function leavesNothing(tx: CommandTx, connection: ConnectionId): Promise<void> {
  await tx
    .select({ connectionId: lakeCopy.connectionId })
    .from(lakeCopy)
    .where(eq(lakeCopy.connectionId, connection))
    .for('update')
  const [left] = await tx
    .select({ id: lakeRun.id })
    .from(lakeRun)
    .where(and(eq(lakeRun.connectionId, connection), eq(lakeRun.parameterLeft, true)))
    .limit(1)
  if (left !== undefined) throw new Failure('COPY_AWS_UNAVAILABLE')
}

/**
 * The sweep of the connection's open round, before its next one opens, then a pass over the
 * parameters its closed rounds left, the one just swept among them.
 */
export async function sweepCopy(deps: SweepDeps, a: Sweeping): Promise<void> {
  await sweep<LakeRunId>({
    ...{ tasks: deps.tasks, log: deps.log, where: a.where, starting: a.starting },
    async open() {
      const [open] = await deps.database.read(a.at, (tx) =>
        tx
          .select({ id: lakeRun.id, task: lakeRun.taskArn, stale: staleSince(lakeRun.startedAt) })
          .from(lakeRun)
          .where(and(eq(lakeRun.connectionId, a.connection), isNull(lakeRun.endedAt))),
      )
      return open === undefined ? undefined : { ...open, id: LakeRunId.parse(open.id) }
    },
    async close(run, stopped) {
      const end = stopped === null ? LOST : stoppedEnd({ ...stopped, reason: null }, 'SWEEP')
      return (await closeLakeRun(deps, a.at, { run, ...end })).kind
    },
    said: 'COPY_RUN_SWEPT',
    fields: { companyId: a.at.companyId, connectionId: a.connection },
  })
  if (a.where === null) return
  await drainMarked(deps, {
    read: (work) => deps.database.read(a.at, work),
    write: (work) => deps.database.command(a.at, work),
    companyId: a.at.companyId,
    connection: a.connection,
    where: a.where,
    skip: a.starting,
    limit: SWEPT_PER_ROUND,
  })
}

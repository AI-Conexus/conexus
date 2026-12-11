import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import { LakeRunId } from '@conexus/hub-api'
import { and, desc, eq, isNotNull, isNull, notInArray } from 'drizzle-orm'
import type { CopyTasks, Where } from '../../platform/aws.ts'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { staleSince, sweep } from '../runs/public.ts'
import type { CompanyScope } from './lake-close.ts'
import { closeLakeRun, deleteParameter, stoppedEnd } from './lake-close.ts'
import { lakeRun } from './tables.ts'

const LOST = {
  end: { kind: 'ERROR', code: 'COPY_TASK_LOST', table: null, system: null },
  tables: [],
  cause: 'SWEEP',
} as const

export type SweepDeps = {
  database: Database
  tasks: CopyTasks
  log: FailureLog
}

type Sweeping = Readonly<{
  at: CompanyScope
  connection: ConnectionId
  where: Where | null
  starting: ReadonlySet<string>
}>

/** How many left parameters a start's pass deletes: AWS takes 3 `DeleteParameter` a second. */
const SWEPT_PER_ROUND = 3
const PAGE = 10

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
}>

/**
 * The parameters the connection's closed rounds left in AWS, deleted one by one, each mark cleared
 * once AWS confirms its delete: `CLEAN` when none is left but the skipped, `LEFT` at the first
 * delete AWS did not confirm, `MORE` at the limit.
 */
export async function drainMarked(
  deps: Pick<SweepDeps, 'tasks' | 'log'>,
  a: Drain,
): Promise<'CLEAN' | 'LEFT' | 'MORE'> {
  let room = a.limit ?? Number.POSITIVE_INFINITY
  for (;;) {
    const page = { skip: a.skip, limit: PAGE }
    const marked = await a.read((tx) => markedOf(tx, a.connection, page))
    if (marked.length === 0) return 'CLEAN'
    for (const round of marked) {
      if (room === 0) return 'MORE'
      room -= 1
      const runId = LakeRunId.parse(round.id)
      const fields = { companyId: a.companyId, connectionId: a.connection, runId }
      if ((await deleteParameter(deps, a.where, fields)) === 'LEFT') return 'LEFT'
      await a.write((tx) =>
        tx.update(lakeRun).set({ parameterLeft: false }).where(eq(lakeRun.id, runId)),
      )
    }
  }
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

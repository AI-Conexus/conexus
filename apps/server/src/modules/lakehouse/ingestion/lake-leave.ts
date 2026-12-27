import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { ConnectionId as ConnectionIdSchema, LakeRunId } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { TaskArn, Where } from '../../../infra/aws/aws.ts'
import type { CommandTx, ReadTx } from '../../../infra/database/database.ts'
import { allowIdle } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'
import { MACHINE_CLOCK } from '../orchestration/index.ts'
import type { CompanyScope } from './lake-close.ts'
import { companyScope, lakeOf, openRoundOf } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import { awsDown, dropTables } from './lake-drop.ts'
import { requestTaskStop, silenceWriter } from './lake-stop.ts'
import type { WriteDoor } from './lake-sweep.ts'
import { DRAIN_MS, drainForExit, drainMarked, leavesNothing } from './lake-sweep.ts'
import { lakeCopy, lakeRun, lakeTable } from './schema.ts'

type Of = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>
type Open = NonNullable<Awaited<ReturnType<typeof openRoundOf>>>

/**
 * How long a leave waits for its task to stop, read every `STOP_POLL_MS`. The task definition sets
 * no `stopTimeout` (`infra/aws/lib/copy.ts`), so ECS kills the container 30 s after the SIGTERM of
 * `StopTask`; the rest covers its STOPPING until ECS says STOPPED, and the whole stays inside the
 * request's socket deadline (`CONNECTION_TIMEOUT_MS`, 110 s). Past it the leave answers 503 and a
 * repeat goes on from where it stopped.
 */
const STOP_WAIT_MS = 60_000
const STOP_POLL_MS = 3_000
// The longest step of a leave: the stop's wait and the few AWS calls around it, 3 s each at most.
const STEP_IDLE_MS = STOP_WAIT_MS + 30_000

async function stoppedIn(deps: LakeCopyDeps, at: Of, where: Where, task: TaskArn) {
  const clock = deps.stopWait ?? MACHINE_CLOCK
  const until = clock.now() + STOP_WAIT_MS
  for (;;) {
    const state = await deps.tasks.state(where, task)
    if (state.kind !== 'DONE') return awsDown(deps.log, at, 'DescribeTasks', state)
    if (state.value.kind !== 'RUNNING') return true
    if (clock.now() + STOP_POLL_MS > until) return false
    await clock.sleep(STOP_POLL_MS)
  }
}

/**
 * The connection's open round ended in AWS before any table is dropped (issue #1356): the writer
 * silenced, then the task stopped and waited for until ECS says STOPPED, since a batch begun before
 * the SIGTERM may still close; then the round closes `INTERRUPTED`. A task AWS does not have counts
 * as stopped.
 */
async function stopRun(
  deps: LakeCopyDeps,
  at: Of,
  scope: CompanyScope,
  where: Where | null,
  open: Open,
) {
  const run = LakeRunId.parse(open.id)
  await deps.runs.leavingRound(run, () => endRound(deps, at, scope, where, run, open.taskArn))
}

async function endRound(
  deps: LakeCopyDeps,
  at: Of,
  scope: CompanyScope,
  where: Where | null,
  run: LakeRunId,
  taskArn: string | null,
) {
  if (where !== null) {
    await silenceWriter(deps, at, where, run)
    const task = await requestTaskStop(deps, at, where, run, taskArn)
    if (task !== null && !(await stoppedIn(deps, at, where, task))) {
      deps.log.error(
        { companyId: at.companyId, connectionId: at.connectionId, runId: run },
        'COPY_TASK_STOP_SLOW',
      )
      throw new Failure('COPY_AWS_UNAVAILABLE')
    }
  }
  await deps.runs.closeLakeRun(scope, {
    run,
    end: { kind: 'INTERRUPTED' },
    tables: [],
    cause: 'LEAVE',
  })
}

/**
 * The connection's open round ended in AWS before its tables or rows go, and its parameter, which
 * its close may have left, deleted again; with AWS out, 503 and nothing more. The older rounds'
 * parameters are drained before the transaction, not here.
 */
async function endRounds(deps: LakeCopyDeps, at: Of, where: Where | null, open: Open | undefined) {
  const scope = companyScope(at.companyId)
  if (open !== undefined) await stopRun(deps, at, scope, where, open)
  if (where === null) return
  const drained = await drainMarked(deps, {
    ...ofSystem(deps, scope),
    ...{ companyId: at.companyId, connection: at.connectionId, where },
    skip: deps.runs.starting,
    limit: 1,
  })
  if (drained === 'LEFT') throw new Failure('COPY_AWS_UNAVAILABLE')
}

function ofSystem(deps: LakeCopyDeps, scope: CompanyScope) {
  return {
    read: <T>(work: (tx: ReadTx) => Promise<T>) => deps.database.read(scope, work),
    write: <T>(work: (tx: CommandTx) => Promise<T>) => deps.database.command(scope, work),
  }
}

/**
 * A step of a leave that deletes in AWS, in one transaction of the person's door, so their role
 * cannot be taken while AWS is asked (security S8).
 */
function admitted(door: WriteDoor, step: (tx: CommandTx) => Promise<void>) {
  return door(async (tx) => {
    await allowIdle(tx, STEP_IDLE_MS)
    await step(tx)
  })
}

/** The company's copies erased, or `COPY_AWS_UNAVAILABLE` with what is left of them kept. */
async function erased(deps: LakeCopyDeps, companyId: CompanyId) {
  const scope = companyScope(companyId)
  const found = await deps.database.read(scope, async (tx) => {
    const copies = await tx.select({ connectionId: lakeCopy.connectionId }).from(lakeCopy)
    const each = []
    for (const copy of copies) {
      const connectionId = ConnectionIdSchema.parse(copy.connectionId)
      each.push({ connectionId, open: await openRoundOf(tx, connectionId) })
    }
    return { each, lake: await lakeOf(tx, companyId) }
  })
  const where = found.lake?.where ?? null
  for (const { connectionId, open } of found.each) {
    await endRounds(deps, { companyId, connectionId }, where, open)
  }
  if (where !== null) await drainedAll(deps, scope, where, found.each)
  await deps.database.command(scope, async (tx) => {
    if (where !== null)
      for (const { connectionId } of found.each) await leavesNothing(tx, connectionId)
    // The company's lake leaving takes its history too: the rounds do not hang from the copies.
    await tx.delete(lakeRun).where(eq(lakeRun.companyId, companyId))
    await tx.delete(lakeCopy).where(eq(lakeCopy.companyId, companyId))
  })
}

/** Every copy's left parameters deleted, all within one `DRAIN_MS`. */
async function drainedAll(
  deps: LakeCopyDeps,
  scope: CompanyScope,
  where: Where,
  copies: readonly Readonly<{ connectionId: ConnectionId }>[],
) {
  const until = MACHINE_CLOCK.now() + DRAIN_MS
  for (const { connectionId } of copies) {
    const drained = await drainMarked(deps, {
      ...ofSystem(deps, scope),
      ...{ companyId: scope.companyId, connection: connectionId, where, until },
      skip: deps.runs.starting,
    })
    if (drained !== 'CLEAN') throw new Failure('COPY_AWS_UNAVAILABLE')
  }
}

/**
 * What a copy owes before its connection's row goes: its rounds ended in AWS, the tables dropped in
 * both areas and no round's parameter left, each AWS first and the row after, so with AWS out the
 * call answers 503 and what is left stays for a repeat; a connection with no copy never calls AWS.
 * The row's key takes `lake_copy`, and the next time in it.
 */
export function createLakeLeave(deps: LakeCopyDeps) {
  return {
    /**
     * Before the transaction that deletes the connection's row, since AWS's pace does not fit inside
     * one: the left parameters, the open round, then each table dropped and its row deleted in a
     * commit of its own, admitted again each time (security S7), so a repeat does only what is left.
     * The connection is `REMOVING` here, so nothing marks or runs a table meanwhile.
     */
    async empty(at: Of, door: WriteDoor): Promise<void> {
      const of = { companyId: at.companyId, connection: at.connectionId }
      await drainForExit(deps, { ...of, door, skip: deps.runs.starting })
      const found = await door(async (tx) => {
        const [copy] = await tx
          .select({ connectionId: lakeCopy.connectionId })
          .from(lakeCopy)
          .where(eq(lakeCopy.connectionId, at.connectionId))
        if (copy === undefined) return undefined
        // A move left half way holds a table under the other name: it ends before the drops.
        await deps.treatment?.().endMove(tx, at.companyId)
        const tables = await tx
          .select({ id: lakeTable.id, name: lakeTable.name, silverName: lakeTable.silverName })
          .from(lakeTable)
          .where(eq(lakeTable.connectionId, at.connectionId))
        const open = await openRoundOf(tx, at.connectionId)
        return { tables, open, lake: await lakeOf(tx, at.companyId) }
      })
      if (found === undefined) return
      const { lake } = found
      await admitted(door, () => endRounds(deps, at, lake?.where ?? null, found.open))
      if (lake !== null) {
        for (const table of found.tables) {
          await admitted(door, async (tx) => {
            await dropTables(deps, at, lake, [table])
            await tx.delete(lakeTable).where(eq(lakeTable.id, table.id))
          })
        }
      }
      deps.log.info(
        { companyId: at.companyId, connectionId: at.connectionId, tables: found.tables.length },
        'LAKE_COPY_LEFT',
      )
    },

    /**
     * Inside the transaction that deletes the connection's row: no round's parameter is left. With
     * no lake nothing can delete one, so none holds the leave.
     */
    async leave(at: Of, tx: CommandTx): Promise<void> {
      if ((await lakeOf(tx, at.companyId)) !== null) await leavesNothing(tx, at.connectionId)
    },

    /**
     * The company's lake leaving, after its tables are dropped: each connection's rounds ended in
     * AWS as a leave ends them, then the copies' rows, which carry the next times, the tables and
     * the rounds. `LEFT` while AWS has not confirmed it all: the lake's operations answer no AWS
     * failure, so the lake stays "Apagando…" and its next read sends this again.
     */
    async erase(companyId: CompanyId): Promise<'ERASED' | 'LEFT'> {
      try {
        await erased(deps, companyId)
        return 'ERASED'
      } catch (error) {
        if (error instanceof Failure && error.code === 'COPY_AWS_UNAVAILABLE') return 'LEFT'
        throw error
      }
    },
  }
}

import type {
  CompanyId,
  ConnectionId,
  PersonId,
  StopLakeCopyRunAnswer,
} from '@conexus/hub-api'
import { LakeRunId } from '@conexus/hub-api'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { Where } from '../../platform/aws.ts'
import { RunParameter, runParameterName } from '../../platform/aws.ts'
import type { Writer } from '../../platform/database.ts'
import { awsDown, requestTaskStop } from '../runs/public.ts'
import { companyScope, lakeOf, openRoundOf } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import { lakeRun } from './tables.ts'

type Of = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/** The round's parameter deleted, so its writer, which reads it before each batch, writes no more. */
export async function silenceWriter(deps: LakeCopyDeps, at: Of, where: Where, run: LakeRunId) {
  const parameter = RunParameter.parse(runParameterName(at.companyId, run))
  const deleted = await deps.tasks.deleteRun(where, parameter)
  if (deleted.kind !== 'DONE') return awsDown(deps.log, at, 'DeleteParameter', deleted)
}

/**
 * The writer silenced and the stop marked by `write`, inside the admission that holds the person's
 * role (security S8); with no task to stop, the round ends here, and a start still on its way
 * undoes its own task.
 */
export function createLakeStop(deps: LakeCopyDeps) {
  return async function stop(at: Of, by: PersonId, write: Writer): Promise<StopLakeCopyRunAnswer> {
    const scope = companyScope(at.companyId)
    const marked = await write(async (tx) => {
      const open = await openRoundOf(tx, at.connectionId)
      if (open === undefined) return undefined
      const lake = await lakeOf(tx, at.companyId)
      const run = LakeRunId.parse(open.id)
      if (lake !== null) await silenceWriter(deps, at, lake.where, run)
      const [asked] = await tx
        .update(lakeRun)
        .set({ stoppedBy: sql`coalesce(${lakeRun.stoppedBy}, ${by})` })
        .where(and(eq(lakeRun.id, run), isNull(lakeRun.endedAt)))
        .returning({ taskArn: lakeRun.taskArn })
      return asked === undefined ? undefined : { run, lake, taskArn: asked.taskArn }
    })
    if (marked === undefined) return { stopping: false }
    const { run, lake } = marked
    deps.log.info({ by, ...at, runId: run }, 'LAKE_COPY_STOP_ASKED')
    const task =
      lake === null ? null : await requestTaskStop(deps, at, lake.where, run, marked.taskArn)
    if (task === null)
      await deps.runs.closeLakeRun(scope, {
        run,
        end: { kind: 'INTERRUPTED' },
        tables: [],
        cause: 'PERSON',
      })
    return { stopping: true }
  }
}

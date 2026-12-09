import type { ConnectionId } from '@conexus/hub-api'
import { LakeRunId } from '@conexus/hub-api'
import { and, eq, isNull } from 'drizzle-orm'
import type { CopyTasks, Where } from '../../platform/aws.ts'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { staleSince, sweep } from '../runs/public.ts'
import type { CompanyScope } from './lake-close.ts'
import { closeLakeRun, deleteParameter, stoppedEnd } from './lake-close.ts'
import { lastClosedOf } from './lake-retry.ts'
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

/**
 * The parameter of the connection's last closed round, deleted again before a new round opens: a
 * close whose delete AWS did not answer, from the start, the sweep or a queue whose redeliveries
 * ran out, left it holding the source's credential.
 */
async function leftParameter(deps: SweepDeps, a: Sweeping) {
  const [last] = await deps.database.read(a.at, (tx) => lastClosedOf(tx, a.connection))
  if (last === undefined || a.where === null) return
  const fields = { companyId: a.at.companyId, connectionId: a.connection }
  await deleteParameter(deps, a.where, { ...fields, runId: LakeRunId.parse(last.id) })
}

/** The sweep of the connection's open round, before its next one opens. */
export async function sweepCopy(deps: SweepDeps, a: Sweeping): Promise<void> {
  await leftParameter(deps, a)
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
}

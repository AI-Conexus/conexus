import { TreatmentRunId } from '@conexus/hub-api'
import { isNull, sql } from 'drizzle-orm'
import type { AwsAnswer, CopyTasks, Where } from '../../platform/aws.ts'
import { TaskArn } from '../../platform/aws.ts'
import type { Database, ReadTx } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { CompanyScope } from '../copies/public.ts'
import { lakeOf } from '../copies/public.ts'
import { treatmentRun } from './tables.ts'
import type { TreatmentEnd } from './treatment-rows.ts'
import { stoppedEnd } from './treatment-rows.ts'

export type TreatmentSweepDeps = Readonly<{
  database: Database
  tasks: Pick<CopyTasks, 'find' | 'state' | 'result'>
  log: FailureLog
  /** The runs still in this Hub's start, which the sweep leaves alone. */
  starting: ReadonlySet<string>
  staleSeconds: number
  close(
    at: CompanyScope,
    run: TreatmentRunId,
    end: TreatmentEnd,
  ): Promise<'CLOSED' | 'ALREADY_CLOSED'>
}>

function openOf(tx: ReadTx, staleSeconds: number) {
  return tx
    .select({
      id: treatmentRun.id,
      task: treatmentRun.task,
      stale: sql<boolean>`${treatmentRun.startedAt} < now() - make_interval(secs => ${staleSeconds})`,
    })
    .from(treatmentRun)
    .where(isNull(treatmentRun.endedAt))
}

/**
 * The copy's sweep (`lake-sweep.ts`) for the company's open treatment run: closed as its task
 * stopped when AWS does not know the task or the run is open past `staleSeconds`, and by the result
 * the task left when it stopped or AWS has forgotten it. A run in this Hub's start, or one AWS does
 * not answer about, stays; the row is read again after AWS answers. The close decides `STOPPED` when
 * a person asked.
 */
export async function sweepTreatment(deps: TreatmentSweepDeps, at: CompanyScope): Promise<void> {
  const { open, lake } = await deps.database.read(at, async (tx) => ({
    open: (await openOf(tx, deps.staleSeconds))[0],
    lake: await lakeOf(tx, at.companyId),
  }))
  if (open === undefined || deps.starting.has(open.id)) return
  const run = TreatmentRunId.parse(open.id)
  async function swept(reason: string, end: TreatmentEnd = { kind: 'LOST', cause: 'SWEEP' }) {
    if (deps.starting.has(run)) return
    const [now] = await deps.database.read(at, (tx) => openOf(tx, deps.staleSeconds))
    if (now?.id !== run || now.task !== open?.task) return
    const closed = await deps.close(at, run, end)
    if (closed === 'CLOSED')
      deps.log.info({ companyId: at.companyId, runId: run, reason }, 'TREATMENT_RUN_SWEPT')
  }
  async function sweptStopped(reason: string, where: Where, exitCode: number | null) {
    const found = await deps.tasks.result(where, run)
    if (found.kind === 'DONE')
      return swept(reason, stoppedEnd({ exitCode, result: found.value }, 'SWEEP'))
  }
  if (open.stale) return swept('STALE')
  if (lake === null) return
  const task: AwsAnswer<TaskArn | null> =
    open.task === null
      ? await deps.tasks.find(lake.where, run)
      : { kind: 'DONE', value: TaskArn.parse(open.task) }
  if (task.kind !== 'DONE') return
  if (task.value === null) return swept('NO_TASK')
  const state = await deps.tasks.state(lake.where, task.value)
  if (state.kind !== 'DONE') return
  if (state.value.kind === 'MISSING') return sweptStopped('MISSING', lake.where, null)
  if (state.value.kind === 'STOPPED')
    return sweptStopped('STOPPED', lake.where, state.value.exitCode)
}

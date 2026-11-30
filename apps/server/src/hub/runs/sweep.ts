import type { LakeRunId, TreatmentRunId } from '@conexus/hub-api'
import type { AnyColumn } from 'drizzle-orm'
import { sql } from 'drizzle-orm'
import type { CopyTasks, Where } from '../../platform/aws.ts'
import type { FailureLog, Scalar } from '../../platform/failure.ts'
import { taskOf } from './launch.ts'
import type { StoppedTask } from './stop-end.ts'

const RUN_STALE_SECONDS = 48 * 60 * 60

/** Whether a round has been open past the time any task may take. */
export function staleSince(startedAt: AnyColumn) {
  return sql<boolean>`${startedAt} < statement_timestamp() - make_interval(secs => ${RUN_STALE_SECONDS})`
}

type OpenRound<Run> = Readonly<{ id: Run; task: string | null; stale: boolean }>

type Sweep<Run> = Readonly<{
  tasks: Pick<CopyTasks, 'find' | 'state' | 'result'>
  log: FailureLog
  /** Where the company's tasks run; null with no lake, when only a stale round closes. */
  where: Where | null
  /** The rounds still in this Hub's start, which the sweep leaves alone. */
  starting: ReadonlySet<string>
  /** The one round the sweep looks at, as its row stands now. */
  open(): Promise<OpenRound<Run> | undefined>
  /** The kind's close of a swept round: by what its stopped task left, or lost with null. */
  close(run: Run, stopped: StoppedTask | null): Promise<'CLOSED' | 'ALREADY_CLOSED'>
  /** The kind's log line of a round the sweep closed, and what it says besides the round. */
  said: string
  fields: Record<string, Scalar>
}>

/**
 * Closes an open round as lost when its task is unknown to AWS (found by its `startedBy` when the
 * Hub fell before keeping the ARN) or the round is stale, and by what the task left in the state
 * bucket when it stopped or AWS has forgotten it. A round still in this Hub's start, or one AWS
 * does not answer about, is left alone; the start and the row are read again after AWS answers,
 * since a start may have entered or kept its task meanwhile. Two sweeps close a round once.
 */
export async function sweep<Run extends LakeRunId | TreatmentRunId>(a: Sweep<Run>): Promise<void> {
  const open = await a.open()
  if (open === undefined || a.starting.has(open.id)) return
  const { id: run, task: kept } = open
  async function swept(reason: string, stopped: StoppedTask | null = null) {
    if (a.starting.has(run)) return
    const now = await a.open()
    if (now?.id !== run || now.task !== kept) return
    if ((await a.close(run, stopped)) === 'CLOSED')
      a.log.info({ ...a.fields, runId: run, reason }, a.said)
  }
  if (open.stale) return swept('STALE')
  const { where } = a
  if (where === null) return
  const task = await taskOf(a.tasks, where, run, kept)
  if (task.kind !== 'DONE') return
  if (task.value === null) return swept('NO_TASK')
  const state = await a.tasks.state(where, task.value)
  if (state.kind !== 'DONE' || state.value.kind === 'RUNNING') return
  const found = await a.tasks.result(where, run)
  if (found.kind !== 'DONE') return
  const exitCode = state.value.kind === 'STOPPED' ? state.value.exitCode : null
  return swept(state.value.kind, { exitCode, result: found.value })
}

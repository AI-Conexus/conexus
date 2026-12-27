import type { LakeRunId, TreatmentRunId } from '@conexus/contracts'
import type { AwsAnswer, CopyTasks, Where } from '../../../infra/aws/aws.ts'
import { TaskArn } from '../../../infra/aws/aws.ts'
import { databaseFailure } from '../../../infra/database/database.ts'
import type { FailureLog, Scalar } from '../../../infra/failure.ts'

const TRIES = 3
const RETRY_WAIT_MS = 1_000

/** The start's time: the machine's in production, a test's own in the tests. */
export type StartClock = Readonly<{ now(): number; sleep(ms: number): Promise<void> }>

export const MACHINE_CLOCK: StartClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}

/** A call tried three times, a second and then two between them, until AWS answers. */
export async function tried<T>(
  clock: StartClock,
  call: () => Promise<AwsAnswer<T>>,
  before?: () => Promise<void>,
): Promise<AwsAnswer<T>> {
  let answer: AwsAnswer<T> = { kind: 'NO_ANSWER' }
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    if (attempt > 1) await clock.sleep(RETRY_WAIT_MS * 2 ** (attempt - 2))
    await before?.()
    answer = await call()
    if (answer.kind !== 'NO_ANSWER') return answer
  }
  return answer
}

type Launch = Readonly<{
  tasks: Pick<CopyTasks, 'stop'>
  log: FailureLog
  clock: StartClock
  where: Where
  run: LakeRunId | TreatmentRunId
  attempt: number
  /** What every log line of this start says about its round. */
  fields: Record<string, Scalar>
  /** The kind's log lines: the ARN not kept, the task stopped back, the task left running. */
  said: Readonly<{ unrecorded: string; undone: string; left: string }>
  /** The kind's `RunTask`, under the attempt's idempotency token. */
  start(token: string): Promise<AwsAnswer<TaskArn>>
  /** Writes the ARN on the round while it is open, and answers the rows it wrote. */
  keep(task: TaskArn): Promise<readonly unknown[]>
}>

type Launched =
  | Exclude<AwsAnswer<TaskArn>, Readonly<{ kind: 'DONE' }>>
  | Readonly<{ kind: 'STARTED' }>
  | Readonly<{ kind: 'UNDONE' }>

/**
 * A round's task started and its ARN kept on the round. The token is the round and the attempt (at
 * most 64 characters), so a repeat of an unanswered `RunTask` starts no second task. A round closed
 * while its start was on the way, by a stop, a leave or a sweep that found no task, is left to the
 * start: it stops its own task and answers `UNDONE`. A task AWS did not start is the caller's to
 * close.
 */
export async function launch(a: Launch): Promise<Launched> {
  const token = `${a.run}-${a.attempt}`
  const task = await tried(a.clock, () => a.start(token))
  if (task.kind !== 'DONE') return task
  try {
    if ((await a.keep(task.value)).length > 0) return { kind: 'STARTED' }
  } catch (error) {
    const failure = databaseFailure(error)
    if (failure.code !== 'DATABASE_UNAVAILABLE') throw failure
    a.log.error(a.fields, a.said.unrecorded)
    return { kind: 'STARTED' }
  }
  a.log.info(a.fields, a.said.undone)
  const stopped = await tried(a.clock, () => a.tasks.stop(a.where, task.value))
  if (stopped.kind !== 'DONE') a.log.error({ ...a.fields, answer: stopped.kind }, a.said.left)
  return { kind: 'UNDONE' }
}

/** The round's task: the ARN kept on it, or the one AWS finds by the round when none was kept. */
export function taskOf(
  tasks: Pick<CopyTasks, 'find'>,
  where: Where,
  run: LakeRunId | TreatmentRunId,
  kept: string | null,
): Promise<AwsAnswer<TaskArn | null>> {
  if (kept === null) return tasks.find(where, run)
  return Promise.resolve({ kind: 'DONE', value: TaskArn.parse(kept) })
}

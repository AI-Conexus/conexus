import type { CompanyId, ConnectionId, LakeRunId, TreatmentRunId } from '@conexus/hub-api'
import type { AwsAnswer, CopyTasks, Where } from '../../platform/aws.ts'
import { TaskArn } from '../../platform/aws.ts'
import { databaseFailure } from '../../platform/database.ts'
import type { FailureLog, Scalar } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'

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
  /** Closes the round whose task AWS did not start. */
  failed(answer: AwsAnswer<TaskArn>): Promise<unknown>
  /** Writes the ARN on the round while it is open, and answers the rows it wrote. */
  keep(task: TaskArn): Promise<readonly unknown[]>
  /** What else a start takes back from a round that closed under it. */
  takenBack?(): Promise<unknown>
}>

async function kept(a: Launch, task: TaskArn) {
  try {
    return (await a.keep(task)).length === 0 ? 'CLOSED' : 'KEPT'
  } catch (error) {
    const failure = databaseFailure(error)
    if (failure.code !== 'DATABASE_UNAVAILABLE') throw failure
    a.log.error(a.fields, a.said.unrecorded)
    return 'UNRECORDED'
  }
}

/**
 * A round's task started and its ARN kept on the round. The token is the round and the attempt (at
 * most 64 characters), so a repeat of an unanswered `RunTask` starts no second task. A round closed
 * while its start was on the way, by a stop, a leave or a sweep that found no task, is left to the
 * start: it stops its own task.
 */
export async function launch(a: Launch): Promise<void> {
  const token = `${a.run}-${a.attempt}`
  const task = await tried(a.clock, () => a.start(token))
  if (task.kind !== 'DONE') {
    await a.failed(task)
    return
  }
  if ((await kept(a, task.value)) !== 'CLOSED') return
  a.log.info(a.fields, a.said.undone)
  const stopped = await tried(a.clock, () => a.tasks.stop(a.where, task.value))
  if (stopped.kind !== 'DONE') a.log.error({ ...a.fields, answer: stopped.kind }, a.said.left)
  await a.takenBack?.()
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

type Asked = Readonly<{ companyId: CompanyId; connectionId?: ConnectionId }>

/** An AWS call a person's request needs and AWS did not answer or refused: logged, then thrown. */
export function awsDown(
  log: FailureLog,
  at: Asked,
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

/** The round's task stopped, found by its round when its ARN was not kept; null when it has none. */
export async function requestTaskStop(
  deps: Readonly<{ tasks: Pick<CopyTasks, 'find' | 'stop'>; log: FailureLog }>,
  at: Asked,
  where: Where,
  run: LakeRunId | TreatmentRunId,
  kept: string | null,
): Promise<TaskArn | null> {
  const task = await taskOf(deps.tasks, where, run, kept)
  if (task.kind !== 'DONE') return awsDown(deps.log, at, 'ListTasks', task)
  if (task.value === null) return null
  const stopped = await deps.tasks.stop(where, task.value)
  if (stopped.kind !== 'DONE') return awsDown(deps.log, at, 'StopTask', stopped)
  return task.value
}

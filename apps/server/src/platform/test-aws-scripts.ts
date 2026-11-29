import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { WireAnswer } from './test-aws.ts'
import { awsRecording } from './test-aws.ts'

/**
 * A scripted answer: the recorded refusal, the answer held past the caller's deadline after it took
 * effect, or silence past the deadline with nothing done.
 */
export type Scripted = 'REFUSED' | 'HELD' | 'SILENT'
const SCRIPTED = ['PutParameter', 'RunTask', 'DeleteParameter'] as const
/** The next answers of the copy's start and end calls, scripted, in order. */
export type Scripts = Record<(typeof SCRIPTED)[number], Scripted[]>

/** A task the double started, kept by its token. */
export type ServedTask = {
  arn: string
  startedBy: string
  token: string
  request: string
  stopped: boolean
  /** ECS's `stoppedAt` in ms; null keeps the recording's. */
  stoppedAt: number | null
  /** After a `StopTask`, the reads of its state still RUNNING before it stops; null when not stopping. */
  stopping: number | null
}

const HELD_MS = 5_000

/** The copy's start as the double sees it: when each parameter arrived, by the test's clock, and the next answers scripted. */
export class CopyStart {
  readonly writes: number[] = []
  readonly scripts: Scripts = { PutParameter: [], RunTask: [], DeleteParameter: [] }
  now: () => number = () => Date.now()

  wrote(): void {
    this.writes.push(this.now())
  }

  /** The next call of this kind is refused as recorded, held past the deadline after it took effect, or silent. */
  script(call: keyof Scripts, answer: Scripted): void {
    this.scripts[call].push(answer)
  }
}

/** A call's answer as its script says: refused as recorded, held after it took effect, or silent. */
export async function scripted(
  scripts: Scripts,
  operation: string,
  answer: () => WireAnswer,
): Promise<WireAnswer> {
  const call = SCRIPTED.find((each) => each === operation)
  if (call === undefined) return answer()
  const next = scripts[call].shift()
  if (next === 'SILENT') {
    await new Promise((resolve) => setTimeout(resolve, HELD_MS))
    return { status: 500, body: '' }
  }
  if (next === 'REFUSED') {
    if (operation !== 'RunTask') throw new Error(`no recorded refusal of ${operation}`)
    return awsRecording('run-task-familia-inexistente')
  }
  const value = answer()
  if (next === 'HELD') await new Promise((resolve) => setTimeout(resolve, HELD_MS))
  return value
}

const Recorded = z.looseObject({ tasks: z.array(z.looseObject({ taskArn: z.string() })) })
const Batch = z.looseObject({ Messages: z.array(z.looseObject({ Body: z.string() })) })
export const RECORDED_TASK =
  Recorded.parse(JSON.parse(awsRecording('run-task').body)).tasks[0]?.taskArn ?? ''
const RECORDED_RUN = '00000000-0000-4000-8000-0000000000a1'
const Stop = z.object({ detail: z.object({ taskArn: z.string(), startedBy: z.string() }) })
export const [STOPPED_BY_HUB, EXITED] = Batch.parse(
  JSON.parse(awsRecording('receive-message-lote').body),
).Messages.map(({ Body }) => ({ body: Body, ...Stop.parse(JSON.parse(Body)).detail }))
export type TaskStop = 'STOPPED_BY_HUB' | 'EXITED'

export function reply(
  recording: string,
  change: (text: string) => string = (text) => text,
): WireAnswer {
  const answer = awsRecording(recording)
  return { ...answer, body: change(answer.body) }
}

/** A recorded answer about the recorded task, said of another task and round (values changed, T29). */
export function aboutTask(recording: string, task: { arn: string; startedBy: string }): WireAnswer {
  return reply(recording, (body) =>
    body.replaceAll(RECORDED_TASK, task.arn).replaceAll(RECORDED_RUN, task.startedBy),
  )
}

const RECORDED_STOPPED_AT = '"stoppedAt":1.795E9'

export function stoppedTask(task: ServedTask): WireAnswer {
  const answer = aboutTask('describe-tasks-parada', task)
  if (!answer.body.includes(RECORDED_STOPPED_AT))
    throw new Error('the recording lost its stoppedAt')
  if (task.stoppedAt === null) return answer
  const at = `"stoppedAt":${task.stoppedAt / 1000}`
  return { ...answer, body: answer.body.replace(RECORDED_STOPPED_AT, at) }
}

const RECORDED_STOPPED = /"stoppedAt":"[^"]*"/

/** A recorded stop event said to have happened at `at`: the one value the grace is counted from. */
export function stoppedAt(body: string, at: number): string {
  if (!RECORDED_STOPPED.test(body)) throw new Error('the recorded stop lost its stoppedAt')
  return body.replace(RECORDED_STOPPED, `"stoppedAt":"${new Date(at).toISOString()}"`)
}

export const TASK_PATH = /task\/conexus-copia\/[0-9a-f]{32}/

/** What waits in the queue, and until when a deferred message stays hidden from a read. */
export class ServedQueue {
  readonly entries: { handle: string; body: string; hiddenUntil: number }[] = []

  put(body: string): void {
    this.entries.push({ handle: randomUUID(), body, hiddenUntil: 0 })
  }

  acknowledge(handle: string | undefined): WireAnswer {
    const at = this.entries.findIndex((entry) => entry.handle === handle)
    if (at < 0) return awsRecording('delete-message-invalido')
    this.entries.splice(at, 1)
    return awsRecording('delete-message')
  }

  defer(handle: string | undefined, seconds: number | undefined, now: number): WireAnswer {
    const entry = this.entries.find((each) => each.handle === handle)
    if (entry === undefined) return awsRecording('delete-message-invalido')
    entry.hiddenUntil = now + (seconds ?? 0) * 1_000
    return awsRecording('change-message-visibility')
  }
}

/** One long poll: what waits in the queue, or, after a short wait, nothing. */
export async function receiveFrom(
  entries: readonly { handle: string; body: string; hiddenUntil: number }[],
  now: number,
): Promise<WireAnswer> {
  const queue = entries.filter(({ hiddenUntil }) => hiddenUntil <= now)
  if (queue.length === 0) {
    await new Promise((resolve) => setTimeout(resolve, 250))
    return awsRecording('receive-message-vazio')
  }
  const messages = queue.map(({ handle, body }) => ({
    Body: body,
    MD5OfBody: createHash('md5').update(body).digest('hex'),
    MessageId: randomUUID(),
    ReceiptHandle: handle,
  }))
  return reply('receive-message-lote', () => JSON.stringify({ Messages: messages }))
}

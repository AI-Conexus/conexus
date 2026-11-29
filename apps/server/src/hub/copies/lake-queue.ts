import { setTimeout as sleep } from 'node:timers/promises'
import type { CompanyId, LakeRunMachine } from '@conexus/hub-api'
import { LakeRunId, SYSTEM_MESSAGE_MAX } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import type { CopyQueue, CopyTasks } from '../../platform/aws.ts'
import { TaskArn } from '../../platform/aws.ts'
import { COPY_CONTAINER } from '../../platform/aws-names.ts'
import type { Database } from '../../platform/database.ts'
import { databaseFailure } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { logFailure } from '../../platform/failure.ts'
import type { CloseCause, RunEnd, RunTableCounts, TreatmentHooks } from './lake-close.ts'
import { closeLakeRun, companyScope, RESULT_GRACE_MS } from './lake-close.ts'
import { CopyTaskResult } from './lake-task.ts'
import { lakeRun } from './tables.ts'

/** A treatment round's result as the queue sees it: its run, the rest read by the treatment. */
const TreatResultEnvelope = z.looseObject({ type: z.literal('TREAT_RESULT'), runId: z.uuid() })

/**
 * What reaches the queue, once read: a copy's or a treatment's result, or ECS's stop of a round's
 * task, whose `runId` is the round of either.
 */
const CopyQueueMessage = z.discriminatedUnion('type', [
  CopyTaskResult,
  TreatResultEnvelope,
  z.object({
    type: z.literal('ECS_STOPPED'),
    runId: z.uuid(),
    task: TaskArn,
    stopCode: z.string(),
    exitCode: z.int().nullable(),
    /** When ECS stopped the task, in ms: the clock of the result's grace. */
    stoppedAt: z.number(),
    /** ECS's own sentence for the stop, with the container's when it gives one. */
    stoppedReason: z.string().nullable(),
  }),
])
type CopyQueueMessage = z.infer<typeof CopyQueueMessage>

const EcsStopped = z
  .object({
    source: z.literal('aws.ecs'),
    'detail-type': z.literal('ECS Task State Change'),
    detail: z.object({
      lastStatus: z.literal('STOPPED'),
      startedBy: z.uuid(),
      taskArn: TaskArn,
      stopCode: z.string(),
      stoppedAt: z.iso.datetime(),
      stoppedReason: z.string().optional(),
      containers: z.array(
        z.object({ name: z.string(), exitCode: z.int().optional(), reason: z.string().optional() }),
      ),
    }),
  })
  .transform(({ detail }): CopyQueueMessage => {
    const container = detail.containers.find(({ name }) => name === COPY_CONTAINER)
    const sentences = [detail.stoppedReason, container?.reason].filter(
      (sentence) => sentence !== undefined,
    )
    return {
      type: 'ECS_STOPPED',
      runId: detail.startedBy,
      task: detail.taskArn,
      stopCode: detail.stopCode,
      exitCode: container?.exitCode ?? null,
      stoppedAt: Date.parse(detail.stoppedAt),
      stoppedReason:
        sentences.length === 0 ? null : sentences.join(': ').slice(0, SYSTEM_MESSAGE_MAX),
    }
  })

const QueueEntry = z.union([CopyTaskResult, TreatResultEnvelope, EcsStopped])

/** ECS's `stopCode` for a `StopTask`: only the Hub stops a copy's task. */
const STOPPED_BY_THE_HUB = 'UserInitiated'
const RECEIVE_RETRY_MS = 5_000

function readEntry(body: string): CopyQueueMessage | null {
  try {
    const read = QueueEntry.safeParse(JSON.parse(body))
    return read.success ? read.data : null
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return null
  }
}

type RoundMessage = Exclude<CopyQueueMessage, { type: 'TREAT_RESULT' }>

function endOf(message: RoundMessage): Readonly<{
  end: RunEnd
  tables: readonly RunTableCounts[]
  cause: CloseCause
  machine?: LakeRunMachine | null
}> {
  if (message.type === 'RESULT') {
    const { outcome: end, tables, machine = null } = message
    return { end, tables, cause: 'RESULT', machine }
  }
  const lost: RunEnd = {
    kind: 'ERROR',
    code: 'COPY_TASK_LOST',
    table: null,
    system:
      message.stoppedReason === null
        ? null
        : { status: null, code: null, message: message.stoppedReason },
  }
  const end: RunEnd = message.stopCode === STOPPED_BY_THE_HUB ? { kind: 'INTERRUPTED' } : lost
  return { end, tables: [], cause: 'ECS_STOPPED' }
}

function exitedWell(
  message: CopyQueueMessage,
): message is Extract<CopyQueueMessage, { type: 'ECS_STOPPED' }> {
  return message.type === 'ECS_STOPPED' && message.exitCode === 0
}

/** Within one batch the results go first: a standard queue keeps no order between them. */
function stopsLast(a: { entry: CopyQueueMessage | null }, b: { entry: CopyQueueMessage | null }) {
  return Number(a.entry?.type === 'ECS_STOPPED') - Number(b.entry?.type === 'ECS_STOPPED')
}

type Kind = 'COPY' | 'TREATMENT'
type Round = Readonly<{ companyId: CompanyId; kind: Kind; open: boolean }>

export type LakeQueueDeps = {
  database: Database
  tasks: CopyTasks
  queue: CopyQueue
  log: FailureLog
  /** The companies with a connection, read by the Hub's own login. */
  companies: () => Promise<readonly CompanyId[]>
  /** The clock of the result's grace; the machine's by default. */
  clock?: Readonly<{ now(): number }>
  /** The treatment's rounds, read from the same queue; none in a Hub without the treatment. */
  treatment?: () => TreatmentHooks
}

/** The round's company, by its id in the copy's rounds and then in the treatment's. */
async function roundOf(deps: LakeQueueDeps, run: string): Promise<Round | undefined> {
  for (const companyId of await deps.companies()) {
    const [row] = await deps.database.read(companyScope(companyId), (tx) =>
      tx.select({ endedAt: lakeRun.endedAt }).from(lakeRun).where(eq(lakeRun.id, run)),
    )
    if (row !== undefined) return { companyId, kind: 'COPY', open: row.endedAt === null }
  }
  const treated = await deps.treatment?.().roundOf(run)
  return treated === undefined ? undefined : { ...treated, kind: 'TREATMENT' }
}

/** A result reaches only a round of its own kind; ECS's stop, either. */
function ofKind(kind: Kind, entry: CopyQueueMessage): boolean {
  if (entry.type === 'ECS_STOPPED') return true
  return (entry.type === 'TREAT_RESULT') === (kind === 'TREATMENT')
}

async function treatmentEnd(deps: LakeQueueDeps, round: Round, entry: CopyQueueMessage) {
  const treatment = deps.treatment?.()
  if (treatment === undefined) return
  if (entry.type !== 'TREAT_RESULT') return treatment.closeLost(round.companyId, entry.runId)
  const read = await treatment.closeResult(round.companyId, entry)
  if (read === 'UNREADABLE') deps.log.error({ runId: entry.runId }, 'COPY_QUEUE_UNREADABLE')
}

async function handle(
  deps: LakeQueueDeps,
  message: { handle: string; entry: CopyQueueMessage | null },
) {
  const { entry } = message
  if (entry === null) {
    deps.log.error({}, 'COPY_QUEUE_UNREADABLE')
    await deps.queue.acknowledge(message.handle)
    return
  }
  const run = entry.runId
  const round = await roundOf(deps, run)
  if (round === undefined || !ofKind(round.kind, entry)) {
    deps.log.info({ runId: run, type: entry.type }, 'COPY_QUEUE_RUN_UNKNOWN')
    await deps.queue.acknowledge(message.handle)
    return
  }
  if (round.open && exitedWell(entry)) {
    const left = entry.stoppedAt + RESULT_GRACE_MS - (deps.clock ?? Date).now()
    if (left > 0) {
      await deps.queue.defer(message.handle, Math.ceil(left / 1_000))
      return
    }
  }
  if (round.kind === 'TREATMENT') await treatmentEnd(deps, round, entry)
  else {
    if (entry.type === 'TREAT_RESULT') return
    const { parameter } = await closeLakeRun(deps, companyScope(round.companyId), {
      ...{ run: LakeRunId.parse(run), ...endOf(entry) },
    })
    if (parameter === 'LEFT') return
  }
  await deps.queue.acknowledge(message.handle)
}

async function waitToRetry(signal: AbortSignal): Promise<void> {
  await sleep(RECEIVE_RETRY_MS, undefined, { signal }).catch((error: unknown) => {
    if (!(error instanceof Error && error.name === 'AbortError')) throw error
  })
}

async function handleBatch(
  deps: LakeQueueDeps,
  bodies: readonly { handle: string; body: string }[],
) {
  const read = bodies.map(({ handle, body }) => ({ handle, entry: readEntry(body) }))
  for (const message of read.sort(stopsLast)) {
    try {
      await handle(deps, message)
    } catch (error) {
      logFailure(deps.log, databaseFailure(error))
    }
  }
}

/**
 * The end of the rounds that run outside the Hub: the queue is read from the Hub's start to its
 * stop, with no memory of the rounds (the long poll does not touch the database, data D27). A
 * message leaves the queue only after `closeLakeRun` wrote the close and deleted the round's
 * parameter. The stop of a task that exited 0 does not close an open round: the queue hides it
 * until `RESULT_GRACE_MS` after ECS's `stoppedAt`, so the grace outlives a Hub that restarts, and
 * the message that comes back to a round still open closes it lost. A parameter AWS did not delete
 * keeps the message for the queue's redelivery, whose close deletes it once again; past three
 * deliveries the next start's sweep deletes it.
 */
export function createLakeQueue(deps: LakeQueueDeps) {
  const stopping = new AbortController()
  let reading: Promise<void> | null = null

  async function read(): Promise<void> {
    const { signal } = stopping
    while (!signal.aborted) {
      try {
        const batch = await deps.queue.receive(signal)
        if (signal.aborted) return
        if (batch.kind === 'DONE') await handleBatch(deps, batch.value)
        else await waitToRetry(signal)
      } catch (error) {
        logFailure(deps.log, databaseFailure(error))
        await waitToRetry(signal)
      }
    }
  }

  return Object.freeze({
    /** Reads the queue until `stop`. */
    start(): void {
      reading ??= read()
    },
    /** Ends the long poll in flight and waits for the message being closed. */
    async stop(): Promise<void> {
      stopping.abort()
      await reading
    },
  })
}

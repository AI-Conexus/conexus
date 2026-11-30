import { setTimeout as sleep } from 'node:timers/promises'
import type { CompanyId } from '@conexus/hub-api'
import { SYSTEM_MESSAGE_MAX } from '@conexus/hub-api'
import { z } from 'zod'
import type { CopyQueue, CopyTasks, Where } from '../../platform/aws.ts'
import { TaskArn } from '../../platform/aws.ts'
import { COPY_CONTAINER } from '../../platform/aws-names.ts'
import { databaseFailure } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { logFailure } from '../../platform/failure.ts'
import type { StoppedTask } from './stop-end.ts'

/** ECS's stop of a round's task, whose `runId` is the round of any kind. */
const EcsStopped = z
  .object({
    source: z.literal('aws.ecs'),
    'detail-type': z.literal('ECS Task State Change'),
    detail: z.object({
      lastStatus: z.literal('STOPPED'),
      startedBy: z.uuid(),
      taskArn: TaskArn,
      stoppedReason: z.string().optional(),
      containers: z.array(
        z.object({ name: z.string(), exitCode: z.int().optional(), reason: z.string().optional() }),
      ),
    }),
  })
  .transform(({ detail }) => {
    const container = detail.containers.find(({ name }) => name === COPY_CONTAINER)
    const sentences = [detail.stoppedReason, container?.reason].filter(
      (sentence) => sentence !== undefined,
    )
    return {
      runId: detail.startedBy,
      exitCode: container?.exitCode ?? null,
      /** ECS's own sentence for the stop, with the container's when it gives one. */
      stoppedReason:
        sentences.length === 0 ? null : sentences.join(': ').slice(0, SYSTEM_MESSAGE_MAX),
    }
  })
type Stop = z.infer<typeof EcsStopped>

const RECEIVE_RETRY_MS = 5_000

function readEntry(body: string): Stop | null {
  try {
    const read = EcsStopped.safeParse(JSON.parse(body))
    return read.success ? read.data : null
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return null
  }
}

/**
 * A kind of round that runs as a task outside the Hub: how its subject finds its rounds and closes
 * one. Each kind's close writes only a round still open, so a stop delivered twice ends it once.
 * Each kind keeps its own table of rounds: a third kind, or a screen of every run of a company, is
 * when they move into one table of runs (founder's decision B, 2026-11-30).
 */
export type RunKind = Readonly<{
  /** The company's rounds still open. */
  openRuns(companyId: CompanyId): Promise<readonly Readonly<{ id: string }>[]>
  /** Whether the round, open or closed, is one of this kind in this company. */
  has(companyId: CompanyId, run: string): Promise<boolean>
  /** Closes the round by what its stopped task left; `REDELIVER` keeps ECS's message. */
  closeStopped(
    companyId: CompanyId,
    run: string,
    stopped: StoppedTask & Readonly<{ reason: string | null }>,
  ): Promise<'ACKNOWLEDGE' | 'REDELIVER'>
}>

type Open = Readonly<{ companyId: CompanyId; kind: RunKind }>

export type RunWatch = Readonly<{
  opened(companyId: CompanyId, run: string, kind: RunKind): void
  ended(run: string): void
}>

type ConsumerDeps = Readonly<{
  tasks: Pick<CopyTasks, 'result'>
  queue: CopyQueue
  log: FailureLog
  /** The companies with a connection, read by the Hub's own login. */
  companies: () => Promise<readonly CompanyId[]>
  /** Where the company's tasks run; null with no lake. */
  where: (companyId: CompanyId) => Promise<Where | null>
  /** Every kind whose tasks stop into this queue, read when first needed. */
  kinds: () => readonly RunKind[]
}>

async function openRuns(deps: ConsumerDeps): Promise<Map<string, Open>> {
  const found = new Map<string, Open>()
  for (const kind of deps.kinds())
    for (const companyId of await deps.companies())
      for (const { id } of await kind.openRuns(companyId)) found.set(id, { companyId, kind })
  return found
}

/** The round's company and kind, by its id: each kind's rounds, company by company. */
async function roundOf(deps: ConsumerDeps, run: string): Promise<Open | undefined> {
  for (const kind of deps.kinds())
    for (const companyId of await deps.companies())
      if (await kind.has(companyId, run)) return { companyId, kind }
  return undefined
}

type Held = Readonly<{ deps: ConsumerDeps; open: Map<string, Open> }>

/**
 * The stop of a round's task closes it by what the task left in the state bucket: it wrote the
 * object before it exited, so before ECS reported the stop. AWS not answering about the object
 * leaves the message for the queue's redelivery.
 */
async function handle(held: Held, message: { handle: string; entry: Stop | null }) {
  const { deps, open } = held
  const { entry } = message
  if (entry === null) {
    deps.log.error({}, 'COPY_QUEUE_UNREADABLE')
    await deps.queue.acknowledge(message.handle)
    return
  }
  const run = entry.runId
  const round = open.get(run) ?? (await roundOf(deps, run))
  if (round === undefined) {
    deps.log.info({ runId: run }, 'COPY_QUEUE_RUN_UNKNOWN')
    await deps.queue.acknowledge(message.handle)
    return
  }
  const { companyId, kind } = round
  const where = await deps.where(companyId)
  const found = where === null ? null : await deps.tasks.result(where, run)
  if (found !== null && found.kind !== 'DONE') return
  const answer = await kind.closeStopped(companyId, run, {
    exitCode: entry.exitCode,
    result: found?.value ?? null,
    reason: entry.stoppedReason,
  })
  if (answer === 'REDELIVER') return
  open.delete(run)
  await deps.queue.acknowledge(message.handle)
}

async function waitToRetry(signal: AbortSignal): Promise<void> {
  await sleep(RECEIVE_RETRY_MS, undefined, { signal }).catch((error: unknown) => {
    if (!(error instanceof Error && error.name === 'AbortError')) throw error
  })
}

async function handleBatch(held: Held, bodies: readonly { handle: string; body: string }[]) {
  for (const { handle: receipt, body } of bodies) {
    try {
      await handle(held, { handle: receipt, entry: readEntry(body) })
    } catch (error) {
      logFailure(held.deps.log, databaseFailure(error))
    }
  }
}

/**
 * The end of the rounds that run outside the Hub: the queue is read only while a round the Hub
 * knows is open (data D27). A message leaves the queue only after its kind closed the round and
 * answered `ACKNOWLEDGE`; otherwise the queue delivers it again.
 */
export function createStopConsumer(deps: ConsumerDeps) {
  const open = new Map<string, Open>()
  const stopping = new AbortController()
  let started = false
  let reading: Promise<void> | null = null

  const watch: RunWatch = {
    opened(companyId, run, kind) {
      open.set(run, { companyId, kind })
      wake()
    },
    ended(run) {
      open.delete(run)
    },
  }
  const held: Held = { deps, open }

  async function read(): Promise<void> {
    const { signal } = stopping
    while (open.size > 0 && !signal.aborted) {
      const batch = await deps.queue.receive(signal)
      if (signal.aborted) return
      if (batch.kind !== 'DONE') await waitToRetry(signal)
      else await handleBatch(held, batch.value)
    }
  }

  function wake(): void {
    if (!started || reading !== null || stopping.signal.aborted || open.size === 0) return
    reading = read()
      .catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
      .finally(() => {
        reading = null
        wake()
      })
  }

  return Object.freeze({
    watch,
    /** Reads the open rounds once, then the queue while one is open. */
    async start(): Promise<void> {
      for (const [run, round] of await openRuns(deps)) open.set(run, round)
      started = true
      wake()
    },
    /** Ends the long poll in flight and waits for the message being closed. */
    async stop(): Promise<void> {
      stopping.abort()
      await reading
    },
    /** Whether a long poll is going on: a test's view of a consumer that sleeps. */
    reading: () => reading !== null,
  })
}

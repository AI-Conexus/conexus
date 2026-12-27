import { setTimeout as sleep } from 'node:timers/promises'
import type { CompanyId } from '@conexus/contracts'
import { LakeRunId, SYSTEM_MESSAGE_MAX } from '@conexus/contracts'
import { eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { CopyQueue, CopyTasks } from '../../../infra/aws/aws.ts'
import { TaskArn } from '../../../infra/aws/aws.ts'
import { COPY_CONTAINER } from '../../../infra/aws/aws-names.ts'
import type { Database } from '../../../infra/database/database.ts'
import { databaseFailure } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { logFailure } from '../../../infra/failure.ts'
import {
  currentTraceParent,
  inTrace,
  noteOnSpan,
  outsideRequest,
} from '../../../infra/tracing/trace.ts'
import type { CloseDeps, TreatmentHooks } from './lake-close.ts'
import { closeLakeRun, companyScope, lakeOf, stoppedEnd } from './lake-close.ts'
import { lakeRun } from './schema.ts'

/** ECS's stop of a round's task, whose `runId` is the round of either kind. */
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
 * Each kind keeps its own table of rounds (founder's decision B, 2026-11-30); a third kind is when
 * they move into one table of runs. The company's runs of a day read both tables (card #2183,
 * approved by the founder on 2026-12-12).
 */
type Kind = 'COPY' | 'TREATMENT'
type Open = Readonly<{
  companyId: CompanyId
  kind: Kind
  /** The trace that opened the round, which its end joins. */
  traceParent: string | null
}>

type RunWatch = Readonly<{
  opened(companyId: CompanyId, run: string, kind?: Kind): void
  ended(run: string): void
}>

export type LakeQueueDeps = {
  database: Database
  tasks: CopyTasks
  queue: CopyQueue
  log: FailureLog
  source: CloseDeps['source']
  /** The companies with a connection, read by the Hub's own login. */
  companies: () => Promise<readonly CompanyId[]>
  /** The treatment's rounds, read from the same queue; none in a Hub without the treatment. */
  treatment?: () => TreatmentHooks
}

async function openRuns(deps: LakeQueueDeps): Promise<Map<string, Open>> {
  const found = new Map<string, Open>()
  for (const companyId of await deps.companies()) {
    const rows = await deps.database.read(companyScope(companyId), (tx) =>
      tx
        .select({ id: lakeRun.id, traceParent: lakeRun.traceParent })
        .from(lakeRun)
        .where(isNull(lakeRun.endedAt)),
    )
    for (const row of rows)
      found.set(row.id, { companyId, kind: 'COPY', traceParent: row.traceParent })
  }
  for (const [run, round] of (await deps.treatment?.().openRuns()) ?? [])
    found.set(run, { ...round, kind: 'TREATMENT' })
  return found
}

/** The round's company, by its id in the copy's rounds and then in the treatment's. */
async function roundOf(deps: LakeQueueDeps, run: string): Promise<Open | undefined> {
  for (const companyId of await deps.companies()) {
    const [row] = await deps.database.read(companyScope(companyId), (tx) =>
      tx.select({ traceParent: lakeRun.traceParent }).from(lakeRun).where(eq(lakeRun.id, run)),
    )
    if (row !== undefined) return { companyId, kind: 'COPY', traceParent: row.traceParent }
  }
  const companyId = await deps.treatment?.().companyOf(run)
  return companyId === undefined ? undefined : { companyId, kind: 'TREATMENT', traceParent: null }
}

type Held = Readonly<{
  deps: LakeQueueDeps
  closing: LakeQueueDeps & { watch: RunWatch }
  open: Map<string, Open>
  leaving: ReadonlySet<string>
}>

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
  // The leave's StopTask is what stopped it: closing here would call the task lost. The message
  // stays for the queue's redelivery, which finds the round closed or, past a leave that gave up,
  // closes it.
  if (held.leaving.has(run)) {
    deps.log.info({ runId: run }, 'COPY_QUEUE_RUN_LEAVING')
    return
  }
  const round = open.get(run) ?? (await roundOf(deps, run))
  if (round === undefined) {
    deps.log.info({ runId: run }, 'COPY_QUEUE_RUN_UNKNOWN')
    await deps.queue.acknowledge(message.handle)
    return
  }
  await inTrace(round.traceParent, 'round.end', () => ended(deps, held, run, round, entry, message))
}

/** Closes a round whose task stopped, in the round's own trace. */
async function ended(
  deps: LakeQueueDeps,
  held: Held,
  run: string,
  round: Open,
  entry: Stop,
  message: { handle: string },
) {
  const { open } = held
  const { companyId } = round
  noteOnSpan({ 'conexus.company.id': companyId, 'conexus.run.id': run })
  const lake = await deps.database.read(companyScope(companyId), (tx) => lakeOf(tx, companyId))
  const found = lake === null ? null : await deps.tasks.result(lake.where, run)
  if (found !== null && found.kind !== 'DONE') return
  const stopped = { exitCode: entry.exitCode, result: found?.value ?? null }
  if (round.kind === 'TREATMENT') await deps.treatment?.().closeStopped(companyId, run, stopped)
  else {
    const end = stoppedEnd({ ...stopped, reason: entry.stoppedReason }, 'ECS_STOPPED')
    const closed = await closeLakeRun(held.closing, companyScope(companyId), {
      ...{ run: LakeRunId.parse(run), ...end },
    })
    if (closed.parameter === 'LEFT') return
  }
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
 * knows is open (data D27). A message leaves the queue only after `closeLakeRun` wrote the close
 * and deleted the round's parameter; a parameter AWS did not delete keeps the message for the
 * queue's redelivery, which the next read of the queue closes again, and past three deliveries the
 * next start's sweep deletes it.
 */
export function createLakeQueue(deps: LakeQueueDeps) {
  const open = new Map<string, Open>()
  const stopping = new AbortController()
  let started = false
  let reading: Promise<void> | null = null

  const watch: RunWatch = {
    opened(companyId, run, kind = 'COPY') {
      noteOnSpan({ 'conexus.company.id': companyId, 'conexus.run.id': run })
      // Told from the work that opened the round, so its trace is the one in hand.
      open.set(run, { companyId, kind, traceParent: currentTraceParent() })
      wake()
    },
    ended(run) {
      open.delete(run)
    },
  }
  const leaving = new Set<string>()
  const held: Held = { deps, closing: { ...deps, watch }, open, leaving }

  /** Runs a leave's end of a round, whose task's stop the queue then leaves to it. */
  async function leavingRound<T>(run: string, end: () => Promise<T>): Promise<T> {
    leaving.add(run)
    try {
      return await end()
    } finally {
      leaving.delete(run)
    }
  }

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
    // The loop outlives the request that woke it, so it starts outside that request's trace.
    reading = outsideRequest(() =>
      read()
        .catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
        .finally(() => {
          reading = null
          wake()
        }),
    )
  }

  return Object.freeze({
    watch,
    leavingRound,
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

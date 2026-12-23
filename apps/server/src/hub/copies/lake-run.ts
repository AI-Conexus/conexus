import { randomUUID } from 'node:crypto'
import type { CompanyId, ConnectionId, LakeTableName, RunLakeCopy } from '@conexus/hub-api'
import { LakeRunId } from '@conexus/hub-api'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { AwsAnswer, CopyQueue, CopyTasks, LakeTables, Where } from '../../platform/aws.ts'
import { bucketName, RunParameter, runParameterName, writerRoleArn } from '../../platform/aws.ts'
import type { Database, Writer } from '../../platform/database.ts'
import { databaseFailure, violatedConstraint } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { logFailure } from '../../platform/failure.ts'
import type { PublicationsOf } from '../apps/public.ts'
import type { CopySource } from '../connectors/public.ts'
import type { StartClock } from '../runs/public.ts'
import { launch, MACHINE_CLOCK, tried } from '../runs/public.ts'
import type { CompanyScope, RunEnd, TreatmentHooks } from './lake-close.ts'
import { closeLakeRun, deleteParameter, lakeOf } from './lake-close.ts'
import { discoverySpec, ensureCopy } from './lake-discover.ts'
import { NEXT_FULL } from './lake-due.ts'
import { createLakeQueue } from './lake-queue.ts'
import { takeRetry } from './lake-retry.ts'
import type { Started } from './lake-spec.ts'
import { mayRetry, readCopy, specOf, writeColumns } from './lake-spec.ts'
import { sweepCopy } from './lake-sweep.ts'
import { lakeCopy, lakeRun } from './tables.ts'

/** The Parameter Store's advanced tier, which `Intelligent-Tiering` picks past the standard 4 KB. */
const PARAMETER_MAX_BYTES = 8 * 1_024
/** Parameter Store's `PutParameter` quota for the account: the start line never passes it. */
const PARAMETER_WRITES_PER_SECOND = 3
/**
 * Fargate's sizes, in 1/1024 vCPU and MiB: 2 vCPU and 4 GB when a round carries a table's
 * first load or reads every table, 1 vCPU and 2 GB otherwise, the task definition's own.
 */
const MACHINES = {
  LARGE: { cpu: 2_048, memory: 4_096 },
  SMALL: { cpu: 1_024, memory: 2_048 },
} as const
const SECOND_MS = 1_000
const UNAVAILABLE: RunEnd = {
  kind: 'ERROR',
  code: 'COPY_LAKE_UNAVAILABLE',
  table: null,
  system: null,
}
const NOT_SERVED: RunEnd = {
  kind: 'ERROR',
  code: 'COPY_SOURCE_NOT_SERVED',
  table: null,
  system: null,
}

export type StartAnswer =
  | Readonly<{ kind: 'QUEUED'; run: LakeRunId }>
  | Readonly<{ kind: 'ALREADY_RUNNING' }>
  | Readonly<{ kind: 'NO_COPY' }>
  | Readonly<{ kind: 'LAKE_OUTDATED' }>

export type LakeRunDeps = {
  database: Database
  tasks: CopyTasks
  tables: Pick<LakeTables, 'forget'>
  /** The recipes whose lakes have the areas a round writes (`AwsConfig.treatable`). */
  treatable: ReadonlySet<string>
  source: CopySource
  /** What the round publishes to the company's apps after the lake's update (apps). */
  publications: PublicationsOf
  log: FailureLog
  /** The companies with a connection, read by the Hub's own login, for the queue's open rounds. */
  companies: () => Promise<readonly CompanyId[]>
  clock?: StartClock
  /** Where ECS's stop of a task arrives: its consumer is the rounds' end. */
  queue: CopyQueue
  /** The copies' clock, made after the rounds: woken when a close sets a next try. */
  retrySet?: () => void
  /** The treatment, made after the copies: its rounds end through the same queue. */
  treatment?: () => TreatmentHooks
}

type Line = ReturnType<typeof startLine>

async function afterTurn(turn: Promise<unknown>): Promise<void> {
  await Promise.allSettled([turn])
}

function startLine(clock: StartClock) {
  let tail: Promise<void> = Promise.resolve()
  let waiting = 0
  const written: number[] = []
  async function writeTurn(): Promise<void> {
    for (;;) {
      const oldest = written[0]
      if (written.length < PARAMETER_WRITES_PER_SECOND || oldest === undefined) break
      const wait = oldest + SECOND_MS - clock.now()
      if (wait <= 0) written.shift()
      else await clock.sleep(wait)
    }
    written.push(clock.now())
  }
  function inLine<T>(work: () => Promise<T>): Promise<T> {
    waiting += 1
    const turn = tail.then(work).finally(() => {
      waiting -= 1
    })
    tail = afterTurn(turn)
    return turn
  }
  return { inLine, writeTurn, waiting: () => waiting, clock }
}

/** What a start needs of its round: whose, and which. */
type Round = Pick<Started, 'at' | 'connection' | 'run'>

async function startFailed(
  deps: LakeRunDeps,
  started: Round,
  call: string,
  answer: AwsAnswer<unknown>,
) {
  const { at, connection } = started
  const run = LakeRunId.parse(started.run)
  const fields = { companyId: at.companyId, connectionId: connection, runId: run }
  const said = { ...fields, call, answer: answer.kind }
  const named = answer.kind === 'REFUSED' ? { ...said, code: answer.code } : said
  deps.log.error(named, 'COPY_LAKE_START_FAILED')
  await closeLakeRun(deps, at, { run, end: UNAVAILABLE, tables: [], cause: 'START' })
}

type Launching = Readonly<{ where: Where; writer: string; spec: string; large: boolean }>

/** A start's turn in the line: the round's parameter written, then its task started. */
async function launched(deps: LakeRunDeps, line: Line, started: Round, a: Launching) {
  const { at, connection } = started
  const run = LakeRunId.parse(started.run)
  const fields = { companyId: at.companyId, connectionId: connection, runId: run }
  const parameter = RunParameter.parse(runParameterName(at.companyId, run))
  const spec = { name: parameter, spec: a.spec }
  const put = await tried(line.clock, () => deps.tasks.putRun(a.where, spec), line.writeTurn)
  if (put.kind !== 'DONE') return startFailed(deps, started, 'PutParameter', put)
  const machine = a.large ? MACHINES.LARGE : MACHINES.SMALL
  const asked = { startedBy: run, writer: a.writer, parameter, machine }
  const task = await launch({
    ...{ tasks: deps.tasks, log: deps.log, clock: line.clock, where: a.where },
    ...{ run, attempt: 1, fields },
    said: {
      unrecorded: 'COPY_TASK_UNRECORDED',
      undone: 'COPY_START_UNDONE',
      left: 'COPY_TASK_LEFT',
    },
    start: (token) => deps.tasks.start(a.where, { ...asked, token }),
    keep: (task) =>
      deps.database.command(at, (tx) =>
        tx
          .update(lakeRun)
          .set({ taskArn: task })
          .where(and(eq(lakeRun.id, run), isNull(lakeRun.endedAt)))
          .returning({ id: lakeRun.id }),
      ),
  })
  // The close that beat the start deleted a parameter the start then wrote again.
  if (task.kind === 'UNDONE') return deleteParameter(deps, a.where, fields)
  if (task.kind !== 'STARTED') return startFailed(deps, started, 'RunTask', task)
}

async function forgotStoppingPoints(
  deps: LakeRunDeps,
  line: Line,
  started: Started,
  where: Where,
  tables: readonly LakeTableName[],
): Promise<boolean> {
  for (const table of tables) {
    const forgot = await tried(line.clock, () =>
      deps.tables.forget(where, started.connection, table),
    )
    if (forgot.kind === 'DONE') continue
    await startFailed(deps, started, 'ForgetStoppingPoint', forgot)
    return false
  }
  return true
}

/** The whole read is done being owed: the places are cleared, so any later round finishes it. */
async function owesNoWholeRead(deps: LakeRunDeps, { at, connection }: Started) {
  await deps.database.command(at, (tx) =>
    tx.update(lakeCopy).set({ fullDueAt: NEXT_FULL }).where(eq(lakeCopy.connectionId, connection)),
  )
}

async function start(deps: LakeRunDeps, line: Line, started: Started) {
  const { at, copy } = started
  const run = LakeRunId.parse(started.run)
  function ended(end: RunEnd) {
    return closeLakeRun(deps, at, { run, end, tables: [], cause: 'START' })
  }
  if (copy.lake === null || !copy.lake.ready) return ended(UNAVAILABLE)
  const { where, lakeId } = copy.lake
  const plan = await writeColumns(deps, started)
  if (plan === 'NOT_SERVED') return ended(NOT_SERVED)
  const { tables } = plan
  // A round with no table the source has reads nothing and fails nothing: no task.
  if (tables.length === 0) {
    if (started.whole) await owesNoWholeRead(deps, started)
    return ended({ kind: 'COMPLETE' })
  }
  const asked = await specOf(deps, started, tables, { where, bucket: bucketName(lakeId) })
  if (asked === null) return
  if (asked.kind === 'FAILED') {
    const { code, system } = asked
    return ended({ kind: 'ERROR', code, table: null, system })
  }
  const { spec, reread, publish } = asked
  const bytes = Buffer.byteLength(spec)
  if (bytes > PARAMETER_MAX_BYTES) {
    deps.log.error({ companyId: at.companyId, runId: run, bytes }, 'COPY_LAKE_START_FAILED')
    return ended(UNAVAILABLE)
  }
  if (!(await forgotStoppingPoints(deps, line, started, where, reread))) return
  if (started.whole) await owesNoWholeRead(deps, started)
  if (publish !== null) {
    const body = JSON.stringify(publish.plan)
    const put = await tried(line.clock, () =>
      deps.tasks.putObject(where, { key: publish.key, body }),
    )
    if (put.kind !== 'DONE') return startFailed(deps, started, 'PutObject', put)
  }
  const writer = writerRoleArn(where.account, lakeId)
  const inTheLake = { ...where, lake: lakeId }
  const large = started.whole || tables.some((table) => table.firstLoad)
  await line.inLine(() => launched(deps, line, started, { where: inTheLake, writer, spec, large }))
}

export type DiscoveryAnswer = 'QUEUED' | 'RUN_OPEN' | 'LAKE_NOT_READY' | 'GONE'

/** The discovery round opened beside the copy's: its own row, never a retry nor a taken try. */
async function openedDiscovery(
  deps: LakeRunDeps,
  at: CompanyScope,
  connection: ConnectionId,
  connectorId: string,
) {
  const run = LakeRunId.parse(randomUUID())
  try {
    return await deps.database.command(at, async (tx) => {
      await ensureCopy(tx, { companyId: at.companyId, connectionId: connection }, connectorId)
      const [inserted] = await tx
        .insert(lakeRun)
        .values({
          id: run,
          companyId: at.companyId,
          connectionId: connection,
          whole: false,
          discovery: true,
          attempt: 1,
          retryable: false,
          startedAt: sql`statement_timestamp()`,
        })
        .returning({ startedAt: lakeRun.startedAt })
      if (inserted === undefined) throw new Error('the insert of the round returned no row')
      return { run, order: inserted.startedAt.getTime() }
    })
  } catch (error) {
    if (violatedConstraint(error) === 'lake_run_open_key') return null
    throw error
  }
}

type NewRound = Omit<typeof lakeRun.$inferInsert, 'startedAt' | 'attempt'> &
  Readonly<{ connectionId: ConnectionId }>

/**
 * The round opened, its pending try taken with it; `started_at` is the database's clock. Null when a
 * round is already open.
 */
async function opened(write: Writer, row: NewRound) {
  try {
    return await write(async (tx) => {
      const retry = await takeRetry(tx, row.connectionId)
      const whole = row.whole || retry.whole
      const [inserted] = await tx
        .insert(lakeRun)
        .values({ ...row, whole, attempt: retry.attempt, startedAt: sql`statement_timestamp()` })
        .returning({ startedAt: lakeRun.startedAt })
      if (inserted === undefined) throw new Error('the insert of the round returned no row')
      return { startedAt: inserted.startedAt, whole }
    })
  } catch (error) {
    if (violatedConstraint(error) === 'lake_run_open_key') return null
    throw error
  }
}

/**
 * The one start of a connection's round, for its clock and for Rodar agora (Relógio): the sweep of
 * its open round, the round opened (the open-round index refuses a second), then the start in the
 * line, with the company's writer role and the round's token, and the task's ARN kept. It answers
 * when the start is in the line, never waiting for the copy. The round is opened by `write`: the
 * clock's in the company's scope, a person's inside the admission that holds their role (S8).
 */
export function createLakeRuns(input: LakeRunDeps) {
  const consumer = createLakeQueue(input)
  const deps = { ...input, watch: consumer.watch }
  const line = startLine(deps.clock ?? MACHINE_CLOCK)
  const starting = new Set<string>()
  const readOnly: ReadonlySet<string> = starting
  const pending = new Set<Promise<void>>()

  async function iniciarRodada(
    at: CompanyScope,
    connection: ConnectionId,
    cause: 'CLOCK' | 'NOW',
    { whole, mayEmpty, wholeTable }: RunLakeCopy = { whole: false },
    write: Writer = (work) => deps.database.command(at, work),
  ): Promise<StartAnswer> {
    const fields = { companyId: at.companyId, connectionId: connection, cause }
    const copy = await readCopy(deps.database, at, connection)
    if (copy === null || copy.tables.length === 0) {
      deps.log.info({ ...fields, reason: 'NO_COPY' }, 'COPY_RUN_SKIPPED')
      return { kind: 'NO_COPY' }
    }
    if (copy.lake !== null && !deps.treatable.has(copy.lake.template)) {
      deps.log.info({ ...fields, reason: 'LAKE_OUTDATED' }, 'COPY_RUN_SKIPPED')
      return { kind: 'LAKE_OUTDATED' }
    }
    const where = copy.lake?.where ?? null
    await sweepCopy(deps, { at, connection, where, starting })
    const run = LakeRunId.parse(randomUUID())
    const retryable = mayRetry({ mayEmpty, wholeTable }, copy.tables)
    const row = { id: run, companyId: at.companyId, connectionId: connection, whole, retryable }
    const round = await opened(write, row)
    if (round === null) {
      deps.log.info({ ...fields, reason: 'ALREADY_RUNNING' }, 'COPY_RUN_SKIPPED')
      return { kind: 'ALREADY_RUNNING' }
    }
    deps.watch.opened(at.companyId, run)
    starting.add(run)
    const order = round.startedAt.getTime()
    const job: Promise<void> = start(deps, line, {
      at,
      connection,
      run,
      order,
      whole: round.whole,
      mayEmpty,
      wholeTable,
      copy,
    })
      .then(() => undefined)
      .catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
      .finally(() => {
        starting.delete(run)
        pending.delete(job)
      })
    pending.add(job)
    const queued = { ...fields, runId: run, whole: round.whole, waiting: line.waiting() }
    deps.log.info(queued, 'COPY_RUN_QUEUED')
    return { kind: 'QUEUED', run }
  }

  async function iniciarDescoberta(
    at: CompanyScope,
    connection: ConnectionId,
  ): Promise<DiscoveryAnswer> {
    const fields = { companyId: at.companyId, connectionId: connection }
    const lake = await deps.database.read(at, (tx) => lakeOf(tx, at.companyId))
    if (lake === null || !lake.ready) return 'LAKE_NOT_READY'
    const login = await deps.source.openDatabase({
      companyId: at.companyId,
      connectionId: connection,
    })
    if (login.kind === 'GONE') return 'GONE'
    await sweepCopy(deps, { at, connection, where: lake.where, starting })
    const round = await openedDiscovery(deps, at, connection, login.connector)
    if (round === null) return 'RUN_OPEN'
    const { run, order } = round
    deps.watch.opened(at.companyId, run)
    starting.add(run)
    const spec = discoverySpec(
      login,
      { run, order, companyId: at.companyId, connectionId: connection },
      { where: lake.where, bucket: bucketName(lake.lakeId) },
    )
    const writer = writerRoleArn(lake.where.account, lake.lakeId)
    const where = { ...lake.where, lake: lake.lakeId }
    const started = { at, connection, run }
    const job: Promise<void> = line
      .inLine(() => launched(deps, line, started, { where, writer, spec, large: false }))
      .then(() => undefined)
      .catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
      .finally(() => {
        starting.delete(run)
        pending.delete(job)
      })
    pending.add(job)
    deps.log.info({ ...fields, runId: run }, 'COPY_DISCOVERY_QUEUED')
    return 'QUEUED'
  }

  return Object.freeze({
    iniciarRodada,
    /** A database connection's round that lists its tables (criterion 19). */
    iniciarDescoberta,
    /** The one close, for the queue's consumer (`lake-queue.ts`) and the sweep. */
    closeLakeRun: (at: CompanyScope, close: Parameters<typeof closeLakeRun>[2]) =>
      closeLakeRun(deps, at, close),
    /** The rounds' end: `start` reads the open rounds once, then the queue while one is open (D27). */
    queue: { start: consumer.start, stop: consumer.stop, reading: consumer.reading },
    /** The consumer told of a treatment round opened and closed, so it reads the queue meanwhile. */
    watch: consumer.watch,
    /** The rounds whose start is still in the line: their parameter may be written again. */
    starting: readOnly,
    /** Resolves when every start in the line has ended: a test's wait, and the Hub's end. */
    async idle(): Promise<void> {
      while (pending.size > 0) await Promise.all(pending)
    },
  })
}

export type LakeRuns = ReturnType<typeof createLakeRuns>

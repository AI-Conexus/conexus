import type {
  ChangedColumn,
  CompanyId,
  ConnectionId,
  DataTreatmentRun,
  LakeRunFailureCode,
  LakeRunId,
  LakeRunMachine,
  LakeTableName,
  SystemMessage,
} from '@conexus/contracts'
import { ConnectionId as ConnectionIdSchema, LAKE_REFUSED_LOGIN_CODES } from '@conexus/contracts'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CopyTasks, Where } from '../../../infra/aws/aws.ts'
import { LakeId, RunParameter, runParameterName } from '../../../infra/aws/aws.ts'
import { AwsAccount, AwsRegion } from '../../../infra/config/aws.ts'
import type { CommandTx, CompanyScope, Database, ReadTx } from '../../../infra/database/database.ts'
import { databaseFailure } from '../../../infra/database/database.ts'
import type { FailureLog, Scalar } from '../../../infra/failure.ts'
import { logFailure } from '../../../infra/failure.ts'
import type { LakeReach } from '../../../platform/identity/index.ts'
import type { CopySource, Discovered } from '../../connectors/index.ts'
import { saveDiscovery } from '../../connectors/index.ts'
import type { StoppedTask } from '../orchestration/index.ts'
import { resultLeft } from '../orchestration/index.ts'
import type { RunTableCounts } from './lake-counted.ts'
import { counted } from './lake-counted.ts'
import type { ProofSource } from './lake-proof.ts'
import { provedLate } from './lake-proof.ts'
import { lakeUpToDate, lockForRetry, setRetry } from './lake-retry.ts'
import { CopyTaskResult } from './lake-task.ts'
import { lakeRun, lakeTableRun } from './schema.ts'

export type { CompanyScope, RunTableCounts }

export function companyScope(companyId: CompanyId): CompanyScope {
  return { kind: 'COMPANY', companyId, personId: null }
}

export type RunEnd =
  | Readonly<{ kind: 'COMPLETE' }>
  | Readonly<{
      kind: 'ERROR'
      code: LakeRunFailureCode
      table: LakeTableName | null
      system: SystemMessage | null
      /** Under `COPY_COLUMN_TYPE_CHANGED`, the column the round refused. */
      column?: ChangedColumn | null | undefined
    }>
  | Readonly<{ kind: 'INTERRUPTED' }>

/**
 * Who closes, for the log: the task's result, the ECS stop, the sweep, the start or the connection
 * leaving; `PERSON` whichever of them ends `INTERRUPTED` a round a person asked to stop.
 */
export type CloseCause = 'RESULT' | 'ECS_STOPPED' | 'SWEEP' | 'START' | 'LEAVE' | 'PERSON'

const LakeRow = z.object({
  lake_id: LakeId,
  state: z.string(),
  account: AwsAccount,
  region: AwsRegion,
  template: z.string(),
})

/** The company's lake as the company's login reads it (decision H): where to reach AWS, and whether it is ready. */
export async function lakeOf(tx: ReadTx, companyId: CompanyId) {
  const found = await tx.execute(
    sql`select lake_id, state, account, region, template from lake.company_lake where company_id = ${companyId}`,
  )
  const [row] = found.rows
  if (row === undefined) return null
  const lake = LakeRow.parse(row)
  const where: Where = { company: companyId, account: lake.account, region: lake.region }
  const ready = lake.state === 'ready'
  return { where, lakeId: lake.lake_id, ready, template: lake.template }
}

/** What a screen reads beside a list of rounds: their tables' rows, and the lake while one is open. */
export async function besideRounds(
  tx: ReadTx,
  companyId: CompanyId,
  runs: readonly Readonly<{ id: string; endedAt: Date | null }>[],
) {
  const ids = runs.map((run) => run.id)
  const carried =
    ids.length === 0
      ? []
      : await tx.select().from(lakeTableRun).where(inArray(lakeTableRun.runId, ids))
  const open = runs.some((run) => run.endedAt === null)
  const lake = open ? await lakeOf(tx, companyId) : null
  return { carried, where: lake?.where ?? null }
}

/** The connection's open round, which a person's stop and the leave end. */
export async function openRoundOf(tx: ReadTx, connection: ConnectionId) {
  const [open] = await tx
    .select({ id: lakeRun.id, taskArn: lakeRun.taskArn })
    .from(lakeRun)
    .where(and(eq(lakeRun.connectionId, connection), isNull(lakeRun.endedAt)))
  return open
}

function machineColumns(machine: LakeRunMachine | null) {
  return {
    cpuAllocated: machine?.allocated.vcpu ?? null,
    memoryAllocatedMib: machine?.allocated.memoryMib ?? null,
    cpuPeak: machine?.peak.vcpu ?? null,
    memoryPeakMib: machine?.peak.memoryMib ?? null,
    machineSamples:
      machine === null ? null : { everySeconds: machine.everySeconds, samples: machine.samples },
  }
}

function columnsOf(end: RunEnd) {
  if (end.kind !== 'ERROR') return { outcome: end.kind, code: null }
  return {
    outcome: end.kind,
    code: end.code,
    failedTable: end.table,
    systemStatus: end.system?.status ?? null,
    systemCode: end.system?.code ?? null,
    systemMessage: end.system?.message ?? null,
    systemReference: end.system?.reference ?? null,
    changedColumn: end.column?.name ?? null,
    changedFrom: end.column?.from ?? null,
    changedTo: end.column?.to ?? null,
  }
}

/**
 * The treatment's side of the copies' end, given by the Hub's start (subjects do not import each
 * other): its rounds share the copy's task definition and queue, and a copy's complete end tells it.
 */
export type TreatmentHooks = Readonly<{
  afterCopy(companyId: CompanyId, copied: readonly LakeTableName[]): Promise<unknown>
  openRuns(): Promise<
    ReadonlyMap<string, Readonly<{ companyId: CompanyId; traceParent: string | null }>>
  >
  /** A move left half way, ended before a table of the company is dropped or renamed (#2422). */
  endMove(tx: CommandTx, companyId: CompanyId): Promise<unknown>
  companyOf(run: string): Promise<CompanyId | undefined>
  /** The round's task stopped: closed by the result it left, read by the treatment's own contract, or lost. */
  closeStopped(
    companyId: CompanyId,
    run: string,
    stopped: Readonly<{ exitCode: number | null; result: unknown }>,
  ): Promise<void>
  /**
   * The company's treatment runs that started in `[from, to)`, newest first, in the reader's
   * transaction, each with only the tables `reach` covers.
   */
  runsOn(
    tx: ReadTx,
    companyId: CompanyId,
    between: readonly [Date, Date],
    reach: LakeReach,
  ): Promise<readonly DataTreatmentRun[]>
  taskOf(
    tx: ReadTx,
    companyId: CompanyId,
    run: string,
  ): Promise<Readonly<{ startedAt: Date; task: string | null }> | null>
}>

export type CloseDeps = {
  database: Database
  tasks: CopyTasks
  log: FailureLog
  source: Pick<CopySource, 'taskRefused' | 'replacedKeyWorks' | 'recovered'> & ProofSource
  /** The copies' clock, told that a close set a next try, which may come before what it sleeps on. */
  retrySet?: () => void
  /** The queue's consumer, told of each round closed (`lake-queue.ts`). */
  watch?: Readonly<{ ended(run: LakeRunId): void }>
  /** The treatment, told of each copy that ends complete. */
  treatment?: () => Pick<TreatmentHooks, 'afterCopy'>
}

/**
 * Where the round's parameter, which holds the source's credential open, stands after a close:
 * `NO_LAKE` when the company's lake row is gone, so the Hub has no AWS to reach.
 */
type ParameterEnd = 'DELETED' | 'LEFT' | 'NO_LAKE'

export type CloseAnswer = Readonly<{ kind: 'CLOSED' | 'ALREADY_CLOSED'; parameter: ParameterEnd }>

type ParameterDeps = Readonly<{ tasks: Pick<CopyTasks, 'deleteRun'>; log: FailureLog }>

export type RunFields = Record<string, Scalar> & { companyId: CompanyId; runId: LakeRunId }

/**
 * The end of a copy round whose task stopped, by the result that counts (`resultLeft`). With none
 * the task is lost, and `closeLakeRun` turns that into interrupted when the Hub asked for the stop
 * (`stoppedBy` is the one owner of that). The result closes it as `RESULT`, the rest as `via`; the
 * sweep has no sentence of ECS's for the stop.
 */
export function stoppedEnd(
  stopped: StoppedTask & Readonly<{ reason: string | null }>,
  via: 'ECS_STOPPED' | 'SWEEP',
) {
  const read = resultLeft(CopyTaskResult, stopped)
  if (read !== null) {
    const { outcome: end, tables, machine = null, discovered } = read
    return { end, tables, cause: 'RESULT', machine, discovered } as const
  }
  const system =
    stopped.reason === null ? null : { status: null, code: null, message: stopped.reason }
  const end: RunEnd = { kind: 'ERROR', code: 'COPY_TASK_LOST', table: null, system }
  return { end, tables: [], cause: via, machine: null, discovered: undefined } as const
}

/**
 * A stop takes the round's parameter, so its task may leave by itself before ECS stops it: the task
 * without a result is then the stop's doing, not a lost task.
 */
function endOfAsked(asked: boolean, end: RunEnd): RunEnd {
  const lost = end.kind === 'ERROR' && end.code === 'COPY_TASK_LOST'
  return asked && lost ? { kind: 'INTERRUPTED' } : end
}

/**
 * What a closed round says of its connection, once committed. Only the task's own result says the
 * source refused the login; what the Hub read itself, it told. A discovery that works again starts
 * the database's copy.
 */
async function toldConnection(
  deps: CloseDeps,
  companyId: CompanyId,
  cause: CloseCause,
  won: Readonly<{ connectionId: ConnectionId; end: RunEnd; startedAt: Date; recovered: boolean }>,
): Promise<void> {
  const { connectionId, end, startedAt } = won
  const at = { companyId, connectionId }
  const refused = end.kind === 'ERROR' && LAKE_REFUSED_LOGIN_CODES.some((code) => code === end.code)
  if (cause === 'RESULT' && refused) await deps.source.taskRefused(at, startedAt)
  // A working key that replaced the round's while it ran has had no round yet.
  const replaced = refused && (await deps.source.replacedKeyWorks(at, startedAt))
  if (won.recovered || replaced) await deps.source.recovered(at)
  else await provedLate(deps, at)
}

/**
 * The one close of a round, for the queue, the sweep, the start, the stop and the leave: who locks
 * the row while it is still open closes it, and only they write the counts, keep the 100 newest
 * rounds and log `COPY_RUN_ENDED`. Every close, the second too, deletes the round's parameter, so a
 * repeat ends a delete AWS did not answer.
 */
export async function closeLakeRun(
  deps: CloseDeps,
  at: CompanyScope,
  close: Readonly<{
    run: LakeRunId
    end: RunEnd
    tables: readonly RunTableCounts[]
    cause: CloseCause
    /** What the task measured of its machine, from its result; written by the close that wins. */
    machine?: LakeRunMachine | null
    /** A discovery round's tables, from its result. */
    discovered?: readonly Discovered[] | undefined
  }>,
): Promise<CloseAnswer> {
  const closed = await deps.database.command(at, async (tx) => {
    const stillOpen = and(eq(lakeRun.id, close.run), isNull(lakeRun.endedAt))
    await lockForRetry(tx, close.run, close.end)
    const [row] = await tx
      .select({
        connectionId: lakeRun.connectionId,
        stoppedBy: lakeRun.stoppedBy,
        attempt: lakeRun.attempt,
        retryable: lakeRun.retryable,
        discovery: lakeRun.discovery,
        startedAt: lakeRun.startedAt,
      })
      .from(lakeRun)
      .where(stillOpen)
      .for('update')
    if (row === undefined) return { won: null, lake: await lakeOf(tx, at.companyId) }
    const by = row.stoppedBy
    const end = endOfAsked(by !== null, close.end)
    await tx
      .update(lakeRun)
      .set({
        endedAt: sql`statement_timestamp()`,
        ...columnsOf(end),
        ...machineColumns(close.machine ?? null),
      })
      .where(eq(lakeRun.id, close.run))
    const connectionId = ConnectionIdSchema.parse(row.connectionId)
    await counted(tx, {
      at,
      connectionId,
      run: close.run,
      interrupted: end.kind === 'INTERRUPTED',
      tables: close.tables,
    })
    const found = { companyId: at.companyId, connectionId, startedAt: row.startedAt }
    const tables = row.discovery && end.kind === 'COMPLETE' ? close.discovered : undefined
    const recovered = tables !== undefined && (await saveDiscovery(tx, found, tables))
    const tried = await setRetry(tx, { ...row, connection: connectionId, run: close.run }, end)
    const won = { connectionId, end, by, tried, startedAt: row.startedAt, recovered }
    return { won, lake: await lakeOf(tx, at.companyId) }
  })
  const of = { companyId: at.companyId, runId: close.run }
  if (closed.won === null) {
    const parameter = await parameterGone(deps, closed.lake, of)
    return { kind: 'ALREADY_CLOSED', parameter }
  }
  deps.watch?.ended(close.run)
  const { connectionId, end, by, tried } = closed.won
  await toldConnection(deps, at.companyId, close.cause, closed.won)
  if (tried) deps.retrySet?.()
  const fields = { ...of, connectionId, cause: close.cause }
  const parameter = await parameterGone(deps, closed.lake, fields)
  deps.log.info(
    {
      ...fields,
      ...(by === null ? {} : { asked: true, by }),
      outcome: end.kind,
      ...(end.kind === 'ERROR' ? { code: end.code } : {}),
      tables: close.tables.length,
      read: close.tables.reduce((sum, table) => sum + table.read, 0),
      written: close.tables.reduce((sum, table) => sum + table.written, 0),
      rounded: close.tables.reduce((sum, table) => sum + table.rounded, 0),
    },
    'COPY_RUN_ENDED',
  )
  if (lakeUpToDate(end)) await toldTreatment(deps, at, close.tables)
  return { kind: 'CLOSED', parameter }
}

/**
 * After the copy's transaction, never inside it: a database out there leaves the copy closed as
 * it is, and the next copy or Tratar agora opens the treatment's round (card, the failures table).
 */
async function toldTreatment(deps: CloseDeps, at: CompanyScope, tables: readonly RunTableCounts[]) {
  const treatment = deps.treatment?.()
  if (treatment === undefined) return
  try {
    await treatment.afterCopy(
      at.companyId,
      tables.map((table) => table.name),
    )
  } catch (error) {
    logFailure(deps.log, databaseFailure(error))
  }
}

function parameterGone(
  deps: ParameterDeps,
  lake: Awaited<ReturnType<typeof lakeOf>>,
  fields: RunFields,
): Promise<ParameterEnd> {
  if (lake === null) return Promise.resolve('NO_LAKE')
  return deleteParameter(deps, lake.where, fields)
}

/** A round's parameter deleted; one AWS does not have counts as deleted (`aws-copy.ts`). */
export async function deleteParameter(
  deps: ParameterDeps,
  where: Where,
  fields: RunFields,
): Promise<'DELETED' | 'LEFT'> {
  const name = RunParameter.parse(runParameterName(fields.companyId, fields.runId))
  const deleted = await deps.tasks.deleteRun(where, name)
  if (deleted.kind === 'DONE') return 'DELETED'
  deps.log.error(
    {
      ...fields,
      answer: deleted.kind,
      ...(deleted.kind === 'REFUSED' ? { code: deleted.code } : {}),
    },
    'COPY_PARAMETER_LEFT',
  )
  return 'LEFT'
}

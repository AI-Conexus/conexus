import { randomUUID } from 'node:crypto'
import type { CompanyId, PersonId, TableRef } from '@conexus/hub-api'
import { CompanyId as CompanyIdSchema, LakeTableName, TreatmentRunId } from '@conexus/hub-api'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import { LakeId } from '../../platform/aws.ts'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import { currentTraceParent } from '../../platform/trace.ts'
import { companiesWithConnections } from '../connectors/public.ts'
import { companyScope } from '../copies/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { StoppedTask } from '../runs/public.ts'
import { resultLeft } from '../runs/public.ts'
import { lastDecidedOf } from './model-runs.ts'
import type { TreatmentReads } from './models.ts'
import { tablesAwaitingFirstCopy, treatModelsOf, treatmentLakeOf } from './models.ts'
import type { LastStatus } from './select.ts'
import { awaitingFirstCopy, selection } from './select.ts'
import type { MoveEndDeps } from './table-move-note.ts'
import { endNotedMove } from './table-move-note.ts'
import { treatmentModelRun, treatmentRun } from './tables.ts'
import { ModelName, RunVersions, TreatTaskResult } from './treat-task.ts'
import type { TreatmentChange } from './treatment-notice.ts'
import { noticesOf } from './treatment-notice.ts'

type AfterCopy = (
  companyId: CompanyId,
  copied: readonly LakeTableName[],
) => Promise<
  | Readonly<{ kind: 'OPENED'; run: TreatmentRunId }>
  | Readonly<{ kind: 'COALESCED'; run: TreatmentRunId }>
  | Readonly<{ kind: 'NOTHING_TO_TREAT' }>
  | Readonly<{ kind: 'LAKE_OUTDATED' }>
>

export type OpenAnswer =
  | Awaited<ReturnType<AfterCopy>>
  | Readonly<{ kind: 'ALREADY_RUNNING'; run: TreatmentRunId }>
  | Readonly<{ kind: 'WAITING_COPY' }>

/** How a run ends: its task's result, its task gone without one, its start failed, or a stop with no task. */
export type TreatmentEnd =
  | Readonly<{ kind: 'RESULT'; result: TreatTaskResult }>
  | Readonly<{ kind: 'LOST'; cause: 'ECS_STOPPED' | 'SWEEP' }>
  | Readonly<{ kind: 'START_FAILED' }>
  | Readonly<{ kind: 'PERSON' }>

/** The end of a run whose task stopped: by the result that counts (`resultLeft`), else lost. */
export function stoppedEnd(stopped: StoppedTask, via: 'ECS_STOPPED' | 'SWEEP'): TreatmentEnd {
  const read = resultLeft(TreatTaskResult, stopped)
  return read === null ? { kind: 'LOST', cause: via } : { kind: 'RESULT', result: read }
}

type Closed = Readonly<{
  state: 'DONE' | 'FAILED' | 'STOPPED'
  failure: (typeof treatmentRun.$inferSelect)['failure']
}>

const Pending = z.array(z.object({ layer: z.literal('bronze'), table: LakeTableName }))

async function lastOf(tx: ReadTx, lakeId: LakeId): Promise<LastStatus> {
  const found = await tx.execute(sql`
    select distinct on (chosen.name) chosen.name, coalesce(model.status, 'FAILED') as status
    from ${treatmentRun} run
    cross join lateral jsonb_array_elements_text(run."select") as chosen(name)
    left join ${treatmentModelRun} model on model.run_id = run.id and model.name = chosen.name
    where run.lake_id = ${lakeId} and run.ended_at is not null
    order by chosen.name, run.started_at desc`)
  const Row = z.object({ name: ModelName, status: z.enum(['BUILT', 'HELD', 'FAILED', 'SKIPPED']) })
  return new Map(found.rows.map((row) => Row.parse(row)).map((row) => [row.name, row.status]))
}

async function runnableOf(
  deps: TreatmentReads,
  tx: ReadTx,
  companyId: CompanyId,
  changed: readonly TableRef[] | 'ALL',
) {
  const lake = await treatmentLakeOf(deps, tx, companyId)
  if (lake.state !== 'CURRENT' || lake.lakeId === null) return null
  const models = await treatModelsOf(deps, tx, companyId)
  const asked =
    changed === 'ALL'
      ? models.map((model) => model.name)
      : selection(models, changed, await lastOf(tx, lake.lakeId))
  const held = awaitingFirstCopy(models, await tablesAwaitingFirstCopy(tx))
  const select = asked.filter((name) => !held.has(name))
  const versions: RunVersions = Object.fromEntries(
    models.flatMap(({ name, versionId }) => (versionId === null ? [] : [[name, versionId]])),
  )
  const allWaiting = asked.length > 0 && select.length === 0
  return { lakeId: lake.lakeId, select, versions, allWaiting }
}

async function inserted(
  tx: CommandTx,
  row: Readonly<{
    companyId: CompanyId
    lakeId: LakeId
    cause: 'COPY' | 'NOW'
    select: unknown
    versions: RunVersions
    requestedBy?: PersonId | null
  }>,
) {
  const run = TreatmentRunId.parse(randomUUID())
  const [opened] = await tx
    .insert(treatmentRun)
    .values({
      ...row,
      id: run,
      state: 'STARTING',
      attempt: 1,
      traceParent: currentTraceParent(),
      startedAt: sql`now()`,
    })
    .onConflictDoNothing({ target: treatmentRun.companyId, where: sql.raw('ended_at is null') })
    .returning({ id: treatmentRun.id })
  return opened === undefined ? null : run
}

/** The changed tables added to the open run's `pending`, once each; null when no run is open. */
async function coalesced(tx: CommandTx, companyId: CompanyId, changed: readonly TableRef[]) {
  const [open] = await tx
    .update(treatmentRun)
    .set({
      pending: sql`(select coalesce(jsonb_agg(distinct table_ref), '[]'::jsonb)
        from jsonb_array_elements(${treatmentRun.pending} || ${JSON.stringify(changed)}::jsonb) table_ref)`,
    })
    .where(and(eq(treatmentRun.companyId, companyId), isNull(treatmentRun.endedAt)))
    .returning({ id: treatmentRun.id })
  return open === undefined ? null : TreatmentRunId.parse(open.id)
}

function closedOf(end: TreatmentEnd, stoppedBy: string | null): Closed {
  if (end.kind === 'RESULT') {
    const { outcome } = end.result
    return outcome.kind === 'COMPLETE'
      ? { state: 'DONE', failure: null }
      : { state: 'FAILED', failure: outcome.code }
  }
  if (stoppedBy !== null || end.kind === 'PERSON') return { state: 'STOPPED', failure: null }
  if (end.kind === 'START_FAILED') return { state: 'FAILED', failure: 'TREAT_START_FAILED' }
  return { state: 'FAILED', failure: 'TREAT_TASK_STOPPED' }
}

/** What a close reads besides the models: who may approve, to be told of what the close changed. */
export type TreatmentClosing = TreatmentReads &
  Readonly<{ identity: Pick<IdentityPorts, 'membersAllowed'> }>

/**
 * The changes this result makes to the models' standing, with who to tell, read before the result
 * is written: "before" is the history without it.
 */
async function changesOf(
  deps: TreatmentClosing,
  tx: CommandTx,
  a: Readonly<{
    companyId: CompanyId
    lakeId: LakeId
    run: TreatmentRunId
    at: Date
    end: TreatmentEnd
  }>,
): Promise<readonly TreatmentChange[]> {
  if (a.end.kind !== 'RESULT') return []
  const { models } = a.end.result
  const before = await lastDecidedOf(
    tx,
    a.lakeId,
    models.map((model) => model.name),
  )
  const notices = noticesOf(before, models)
  if (notices.length === 0) return []
  const recipients = await deps.identity.membersAllowed(tx, {
    companyId: a.companyId,
    action: 'approveTreatment',
    locks: false,
  })
  const { companyId, run: runId, at } = a
  return notices.map((notice) => ({ ...notice, companyId, runId, recipients, at }))
}

async function modelRunsWritten(
  tx: CommandTx,
  a: Readonly<{
    companyId: CompanyId
    run: TreatmentRunId
    versions: RunVersions
    result: TreatTaskResult
  }>,
) {
  if (a.result.models.length === 0) return
  await tx.insert(treatmentModelRun).values(
    a.result.models.map((model) => ({
      runId: a.run,
      companyId: a.companyId,
      name: model.name,
      versionId: a.versions[model.name] ?? null,
      status: model.status,
      rows: model.status === 'BUILT' ? model.rows : null,
      bytes: model.status === 'BUILT' ? (model.bytes ?? null) : null,
      failure: model.status === 'FAILED' ? model.failure : null,
      line: model.status === 'FAILED' ? model.line : null,
      tests: model.status === 'BUILT' || model.status === 'HELD' ? model.tests : null,
    })),
  )
}

export type OpenCause = 'COPY' | 'NOW'
export type OpenAsk =
  | Readonly<{ cause: 'COPY'; changed: readonly TableRef[] }>
  | Readonly<{ cause: 'NOW'; requestedBy: PersonId }>

/** The run this ask joins when another is open: Tratar agora only names it; a copy adds its tables. */
async function joined(
  tx: CommandTx,
  companyId: CompanyId,
  ask: OpenAsk,
): Promise<OpenAnswer | null> {
  if (ask.cause === 'COPY') {
    const into = await coalesced(tx, companyId, ask.changed)
    return into === null ? null : { kind: 'COALESCED', run: into }
  }
  const [open] = await tx
    .select({ id: treatmentRun.id })
    .from(treatmentRun)
    .where(isNull(treatmentRun.endedAt))
  return open === undefined ? null : { kind: 'ALREADY_RUNNING', run: TreatmentRunId.parse(open.id) }
}

/** One try at opening: null when the open run closed between the insert and the join. */
export async function openIn(
  deps: MoveEndDeps,
  tx: CommandTx,
  companyId: CompanyId,
  ask: OpenAsk,
): Promise<OpenAnswer | null> {
  // A run builds each table under its name, so a move left half way ends first.
  await endNotedMove(deps, tx, companyId)
  const chosen = await runnableOf(deps, tx, companyId, ask.cause === 'NOW' ? 'ALL' : ask.changed)
  if (chosen === null) return { kind: 'LAKE_OUTDATED' }
  if (chosen.allWaiting && ask.cause === 'NOW') return { kind: 'WAITING_COPY' }
  if (chosen.select.length === 0) return { kind: 'NOTHING_TO_TREAT' }
  const requestedBy = ask.cause === 'NOW' ? ask.requestedBy : null
  const { lakeId, select, versions } = chosen
  const row = { companyId, lakeId, cause: ask.cause, select, versions, requestedBy }
  const run = await inserted(tx, row)
  return run === null ? joined(tx, companyId, ask) : { kind: 'OPENED', run }
}

/** The run a close opens by the tables copied while it ran, in the close's transaction (F14). */
async function nextOf(
  deps: TreatmentReads,
  tx: CommandTx,
  companyId: CompanyId,
  pending: unknown,
): Promise<TreatmentRunId | null> {
  const changed = Pending.parse(pending)
  if (changed.length === 0) return null
  const chosen = await runnableOf(deps, tx, companyId, changed)
  if (chosen === null || chosen.select.length === 0) return null
  const { lakeId, select, versions } = chosen
  return inserted(tx, { companyId, lakeId, cause: 'COPY', select, versions })
}

/** What the task said it read and the engine's time; nothing from an image that says neither. */
function measureOf(end: TreatmentEnd) {
  const measure = end.kind === 'RESULT' ? end.result.measure : undefined
  return measure === undefined
    ? {}
    : { dataReadBytes: measure.scannedBytes, engineMs: measure.engineMs }
}

/**
 * The one close of a run: who locks the row while it is still open writes the end, each model's
 * status and the next run by `pending`, in one transaction; null when it was closed already. The
 * `UPDATE` repeats the open condition, so a lock that failed would still close the run once.
 */
export async function closedIn(
  deps: TreatmentClosing,
  tx: CommandTx,
  a: Readonly<{ companyId: CompanyId; run: TreatmentRunId; end: TreatmentEnd }>,
) {
  const { companyId, run, end } = a
  const [row] = await tx
    .select({
      attempt: treatmentRun.attempt,
      stoppedBy: treatmentRun.stoppedBy,
      pending: treatmentRun.pending,
      lakeId: treatmentRun.lakeId,
      versions: treatmentRun.versions,
    })
    .from(treatmentRun)
    .where(and(eq(treatmentRun.id, run), isNull(treatmentRun.endedAt)))
    .for('update')
  if (row === undefined) return null
  if (end.kind === 'RESULT' && end.result.attempt !== row.attempt) return null
  const state = closedOf(end, row.stoppedBy)
  const [ended] = await tx
    .update(treatmentRun)
    .set({ ...state, ...measureOf(end), endedAt: sql`now()` })
    .where(and(eq(treatmentRun.id, run), isNull(treatmentRun.endedAt)))
    .returning({ at: treatmentRun.endedAt })
  if (ended === undefined || ended.at === null) return null
  const lakeId = LakeId.parse(row.lakeId)
  const changes = await changesOf(deps, tx, { ...{ companyId, lakeId, run, end }, at: ended.at })
  if (end.kind === 'RESULT') {
    const versions = RunVersions.parse(row.versions)
    await modelRunsWritten(tx, { companyId, run, versions, result: end.result })
  }
  const next = state.state === 'STOPPED' ? null : await nextOf(deps, tx, companyId, row.pending)
  return { state, next, changes }
}

/**
 * The companies with an open run, read by the Hub's own login: not by their connections, since a run
 * outlives the disconnection of the only one.
 */
export async function companiesWithOpenRuns(database: Database): Promise<CompanyId[]> {
  const found = await database.installationRead((tx) =>
    tx.execute(sql`select company_id from treatment.companies_with_open_runs()`),
  )
  return found.rows.map((row) => CompanyIdSchema.parse(Object(row).company_id))
}

/** Every open run, by company: the queue consumer's round on the Hub's start. */
export async function openRunsOf(database: Database) {
  const found = new Map<string, Readonly<{ companyId: CompanyId; traceParent: string | null }>>()
  for (const companyId of await companiesWithOpenRuns(database)) {
    const rows = await database.read(companyScope(companyId), (tx) =>
      tx
        .select({ id: treatmentRun.id, traceParent: treatmentRun.traceParent })
        .from(treatmentRun)
        .where(isNull(treatmentRun.endedAt)),
    )
    for (const row of rows) found.set(row.id, { companyId, traceParent: row.traceParent })
  }
  return found
}

export async function companyOfRun(database: Database, run: string) {
  const parsed = TreatmentRunId.safeParse(run)
  if (!parsed.success) return undefined
  const companies = new Set([
    ...(await companiesWithConnections(database)),
    ...(await companiesWithOpenRuns(database)),
  ])
  for (const companyId of companies) {
    const [row] = await database.read(companyScope(companyId), (tx) =>
      tx.select({ id: treatmentRun.id }).from(treatmentRun).where(eq(treatmentRun.id, parsed.data)),
    )
    if (row !== undefined) return companyId
  }
  return undefined
}

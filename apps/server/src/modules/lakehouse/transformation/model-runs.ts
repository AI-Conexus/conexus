import type { CompanyId, DataTreatmentRun, TreatedTableRun } from '@conexus/contracts'
import { ModelRunView, PAGE_SIZE, RunView, TreatmentRunId } from '@conexus/contracts'
import type { SQL } from 'drizzle-orm'
import { and, desc, eq, getTableColumns, gte, inArray, lt, ne } from 'drizzle-orm'
import { z } from 'zod'
import type { LakeId } from '../../../infra/aws/aws.ts'
import type { ReadTx } from '../../../infra/database/database.ts'
import type { LakeReach } from '../../../platform/identity/index.ts'
import { personNameColumn, reachesTable, requesterOf } from '../../../platform/identity/index.ts'
import { treatmentModelRun, treatmentRun, treatmentVersion } from './schema.ts'
import { ModelName, modelTableOf, TreatmentVersionId } from './treat-task.ts'
import type { BeforeStatus } from './treatment-notice.ts'

const RUN_COLUMNS = { ...getTableColumns(treatmentModelRun), at: treatmentRun.endedAt }

/** The last run of each of the models in the lake that wrote or failed: a skipped model keeps its table, and the rows of its last good run. */
export async function lastModelRunsOf(tx: ReadTx, lakeId: LakeId | null, names: readonly string[]) {
  if (lakeId === null || names.length === 0) return []
  return tx
    .selectDistinctOn([treatmentModelRun.name], RUN_COLUMNS)
    .from(treatmentModelRun)
    .innerJoin(treatmentRun, eq(treatmentRun.id, treatmentModelRun.runId))
    .where(
      and(
        eq(treatmentRun.lakeId, lakeId),
        inArray(treatmentModelRun.name, [...names]),
        ne(treatmentModelRun.status, 'SKIPPED'),
      ),
    )
    .orderBy(treatmentModelRun.name, desc(treatmentRun.startedAt))
}

const Decided = z.enum(['BUILT', 'HELD'])

/** The last `BUILT` or `HELD` status of each model in the lake: a failed or skipped run says nothing about the data. */
export async function lastDecidedOf(tx: ReadTx, lakeId: LakeId, names: readonly string[]) {
  if (names.length === 0) return new Map<ModelName, BeforeStatus>()
  const rows = await tx
    .selectDistinctOn([treatmentModelRun.name], {
      name: treatmentModelRun.name,
      status: treatmentModelRun.status,
    })
    .from(treatmentModelRun)
    .innerJoin(treatmentRun, eq(treatmentRun.id, treatmentModelRun.runId))
    .where(
      and(
        eq(treatmentRun.lakeId, lakeId),
        inArray(treatmentModelRun.name, [...names]),
        inArray(treatmentModelRun.status, Decided.options),
      ),
    )
    .orderBy(treatmentModelRun.name, desc(treatmentRun.startedAt))
  return new Map(rows.map((row) => [ModelName.parse(row.name), Decided.parse(row.status)]))
}

/** The last build of each model, by name, and its version; a model that never built is absent. */
export async function lastBuiltOf(
  tx: ReadTx,
  lakeId: LakeId | null,
  names: readonly string[],
): Promise<
  ReadonlyMap<
    string,
    {
      builtAt: Date | null
      versionId: TreatmentVersionId | null
      rows: number | null
      bytes: number | null
    }
  >
> {
  if (lakeId === null || names.length === 0) return new Map()
  const rows = await tx
    .selectDistinctOn([treatmentModelRun.name], {
      name: treatmentModelRun.name,
      builtAt: treatmentRun.endedAt,
      versionId: treatmentModelRun.versionId,
      rows: treatmentModelRun.rows,
      bytes: treatmentModelRun.bytes,
    })
    .from(treatmentModelRun)
    .innerJoin(treatmentRun, eq(treatmentRun.id, treatmentModelRun.runId))
    .where(
      and(
        eq(treatmentRun.lakeId, lakeId),
        inArray(treatmentModelRun.name, [...names]),
        eq(treatmentModelRun.status, 'BUILT'),
      ),
    )
    .orderBy(treatmentModelRun.name, desc(treatmentRun.startedAt))
  return new Map(
    rows.map(({ name, versionId, ...build }) => {
      const from = versionId === null ? null : TreatmentVersionId.parse(versionId)
      return [name, { ...build, versionId: from }]
    }),
  )
}

/** One model's newest page of runs in the lake. */
export async function modelRunsOf(tx: ReadTx, lakeId: LakeId | null, name: string) {
  if (lakeId === null) return []
  return tx
    .select({ ...RUN_COLUMNS, startedAt: treatmentRun.startedAt })
    .from(treatmentModelRun)
    .innerJoin(treatmentRun, eq(treatmentRun.id, treatmentModelRun.runId))
    .where(and(eq(treatmentRun.lakeId, lakeId), eq(treatmentModelRun.name, name)))
    .orderBy(desc(treatmentRun.startedAt))
    .limit(PAGE_SIZE)
}

type ModelRunRow = Awaited<ReturnType<typeof lastModelRunsOf>>[number]

/** A `HELD` run written before its tests were kept has none to show; a `BUILT` one then has no list. */
export function modelRunViewOf(row: ModelRunRow): ModelRunView {
  const tests = row.status === 'HELD' ? (row.tests ?? []) : (row.tests ?? undefined)
  return ModelRunView.parse({ ...row, tests, at: row.at?.toISOString() })
}

export function treatedTableRunViewOf(
  row: Awaited<ReturnType<typeof modelRunsOf>>[number],
): TreatedTableRun {
  return {
    run: TreatmentRunId.parse(row.runId),
    startedAt: row.startedAt.toISOString(),
    result: modelRunViewOf(row),
  }
}

const RUN_ROW = {
  ...getTableColumns(treatmentRun),
  stoppedByName: personNameColumn(treatmentRun.stoppedBy),
  requestedByName: personNameColumn(treatmentRun.requestedBy),
}

/** A run as the contract states it; who stopped it is named even after they left the company. */
function runViewOf(row: Awaited<ReturnType<typeof runsAt>>[number]): RunView {
  return RunView.parse({
    state: row.state,
    since: row.startedAt.toISOString(),
    stopping: row.stoppedBy !== null,
    at: row.endedAt?.toISOString(),
    failure: row.failure,
    stoppedBy: row.stoppedByName === null ? null : { name: row.stoppedByName },
  })
}

function runsAt(tx: ReadTx, where: SQL | undefined) {
  return tx.select(RUN_ROW).from(treatmentRun).where(where).orderBy(desc(treatmentRun.startedAt))
}

export async function lastRunOf(tx: ReadTx, lakeId: LakeId | null): Promise<RunView | null> {
  if (lakeId === null) return null
  const [row] = await runsAt(tx, eq(treatmentRun.lakeId, lakeId)).limit(1)
  return row === undefined ? null : runViewOf(row)
}

/** When a run started and the task it was given, for the reader of its log; null when there is none. */
export async function runTaskOf(tx: ReadTx, companyId: CompanyId, run: string) {
  const [row] = await tx
    .select({ startedAt: treatmentRun.startedAt, task: treatmentRun.task })
    .from(treatmentRun)
    .where(and(eq(treatmentRun.companyId, companyId), eq(treatmentRun.id, run)))
  return row ?? null
}

/**
 * The company's runs that started in `[from, to)`, newest first, each with the tables of `reach`
 * it built, held, skipped or failed; a run left with none says so by an empty list.
 */
export async function dayRunsOf(
  tx: ReadTx,
  companyId: CompanyId,
  [from, to]: readonly [Date, Date],
  reach: LakeReach,
): Promise<DataTreatmentRun[]> {
  const between = and(
    eq(treatmentRun.companyId, companyId),
    gte(treatmentRun.startedAt, from),
    lt(treatmentRun.startedAt, to),
  )
  const runs = await runsAt(tx, between)
  const models =
    runs.length === 0
      ? []
      : await tx
          .select({ ...RUN_COLUMNS, version: treatmentVersion.number })
          .from(treatmentModelRun)
          .innerJoin(treatmentRun, eq(treatmentRun.id, treatmentModelRun.runId))
          .leftJoin(treatmentVersion, eq(treatmentVersion.id, treatmentModelRun.versionId))
          .where(between)
          .orderBy(treatmentModelRun.name)
  return runs.map((run) => ({
    kind: 'treatment',
    id: TreatmentRunId.parse(run.id),
    cause: run.cause,
    run: runViewOf(run),
    startedAt: run.startedAt.toISOString(),
    requestedBy: requesterOf(run.requestedBy, run.requestedByName),
    measure:
      run.dataReadBytes === null || run.engineMs === null
        ? null
        : { scannedBytes: run.dataReadBytes, engineMs: run.engineMs },
    models: models.flatMap((model) => {
      if (model.runId !== run.id) return []
      const table = modelTableOf(ModelName.parse(model.name))
      if (!reachesTable(reach, table.layer, table.name)) return []
      return { ...table, version: model.version, result: modelRunViewOf(model) }
    }),
  }))
}

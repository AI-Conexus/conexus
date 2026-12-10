import type { CompanyId, LakeTableName, TreatmentRunId } from '@conexus/hub-api'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { CopyTasks } from '../../platform/aws.ts'
import { bucketName, runResultObject, treaterRoleArn, treatSpecKey } from '../../platform/aws.ts'
import type { Database, ReadTx } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { CompanyScope } from '../copies/public.ts'
import { lakeOf } from '../copies/public.ts'
import type { StartClock } from '../runs/public.ts'
import { launch, tried } from '../runs/public.ts'
import { treatModelsOf } from './models.ts'
import { treatmentRun } from './tables.ts'
import { TreatTaskSpec } from './treat-task.ts'
import type { NotifyTreatment } from './treatment-notice.ts'
import type { TreatmentClosing, TreatmentEnd } from './treatment-rows.ts'

export type TreatmentRunDeps = TreatmentClosing &
  Readonly<{
    database: Database
    tasks: CopyTasks
    log: FailureLog
    /** The copies' queue consumer, which reads the queue while a run is open (data D27). */
    watch: () => Readonly<{
      opened(companyId: CompanyId, run: string, kind: 'TREATMENT'): void
      ended(run: string): void
    }>
    /** What a close that changes a model's standing tells, after it commits (U7). */
    notify: Readonly<{ treatmentChanged: NotifyTreatment }>
    clock?: StartClock
    /** The conditions of the marks on each table of the lake, which the task puts back after a swap (U4). */
    marksOf: (
      tx: ReadTx,
      companyId: CompanyId,
    ) => Promise<(layer: 'tratado' | 'negocio', table: LakeTableName) => readonly string[]>
    /** The lake's marks, told of each run closed: a swap's rename erases its tables' grants (U1). */
    lakeChanged?: (companyId: CompanyId) => void
  }>

/** The task definition's own machine: dbt sends the SQL to Athena, which does the work. */
const MACHINE = { cpu: 1_024, memory: 2_048 } as const

/** What a start needs: the runs' ports, their clock, and the close a failed start ends with. */
export type StartLine = Readonly<{
  deps: TreatmentRunDeps
  clock: StartClock
  close(at: CompanyScope, run: TreatmentRunId, end: TreatmentEnd): Promise<unknown>
}>

function fieldsOf(at: CompanyScope, run: TreatmentRunId) {
  return { companyId: at.companyId, runId: run }
}

async function startFailed(
  line: StartLine,
  at: CompanyScope,
  run: TreatmentRunId,
  call: string,
  kind: string,
) {
  line.deps.log.error({ ...fieldsOf(at, run), call, answer: kind }, 'TREAT_START_FAILED')
  await line.close(at, run, { kind: 'START_FAILED' })
}

async function specOf(deps: TreatmentRunDeps, at: CompanyScope, run: TreatmentRunId) {
  return deps.database.read(at, async (tx) => {
    const [row] = await tx
      .select({ select: treatmentRun.select, attempt: treatmentRun.attempt })
      .from(treatmentRun)
      .where(and(eq(treatmentRun.id, run), isNull(treatmentRun.endedAt)))
    if (row === undefined) return 'CLOSED'
    const lake = await lakeOf(tx, at.companyId)
    if (lake === null) return null
    const marksOf = await deps.marksOf(tx, at.companyId)
    const models = (await treatModelsOf(deps, tx, at.companyId)).map((model) => ({
      ...model,
      marks: marksOf(model.layer, model.table),
    }))
    const names = new Set<string>(models.map((model) => model.name))
    const select = z.array(z.string()).parse(row.select)
    const { region, account } = lake.where
    const spec = TreatTaskSpec.safeParse({
      ...{ version: 1, runId: run, attempt: row.attempt, companyId: at.companyId },
      lake: {
        bucketArn: `arn:aws:s3tables:${region}:${account}:bucket/${bucketName(lake.lakeId)}`,
        region,
      },
      resultObject: runResultObject(lake.where, run),
      models,
      select: select.filter((name) => names.has(name)),
    })
    return { spec, attempt: row.attempt, where: lake.where, lakeId: lake.lakeId }
  })
}

/** The start of an open run: its specification in the state bucket, then the copy's task with the treater's role. */
export async function startRun(
  line: StartLine,
  at: CompanyScope,
  run: TreatmentRunId,
): Promise<void> {
  const { deps, clock } = line
  const asked = await specOf(deps, at, run)
  if (asked === 'CLOSED') return
  if (asked === null) return startFailed(line, at, run, 'Spec', 'NO_LAKE')
  if (!asked.spec.success) return startFailed(line, at, run, 'Spec', 'NOTHING_SELECTED')
  const { where, attempt } = asked
  const key = treatSpecKey(at.companyId, run, attempt)
  const text = JSON.stringify(asked.spec.data)
  const put = await tried(clock, () => deps.tasks.putObject(where, { key, body: text }))
  if (put.kind !== 'DONE') return startFailed(line, at, run, 'PutObject', put.kind)
  deps.log.info({ ...fieldsOf(at, run), key }, 'TREATMENT_SPEC_WRITTEN')
  const role = treaterRoleArn(where.account, asked.lakeId)
  const sent = { startedBy: run, role, object: { key }, machine: MACHINE }
  const task = await launch({
    ...{ tasks: deps.tasks, log: deps.log, clock, where, run, attempt },
    fields: fieldsOf(at, run),
    said: {
      unrecorded: 'TREAT_TASK_UNRECORDED',
      undone: 'TREAT_START_UNDONE',
      left: 'TREAT_TASK_LEFT',
    },
    start: (token) => deps.tasks.treat({ ...where, lake: asked.lakeId }, { ...sent, token }),
    keep: (task) =>
      deps.database.command(at, (tx) =>
        tx
          .update(treatmentRun)
          .set({ task, state: 'RUNNING' })
          .where(and(eq(treatmentRun.id, run), isNull(treatmentRun.endedAt)))
          .returning({ id: treatmentRun.id }),
      ),
  })
  if (task.kind === 'REFUSED' || task.kind === 'NO_ANSWER')
    return startFailed(line, at, run, 'RunTask', task.kind)
}

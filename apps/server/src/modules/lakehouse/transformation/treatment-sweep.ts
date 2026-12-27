import { TreatmentRunId } from '@conexus/contracts'
import { isNull } from 'drizzle-orm'
import type { CopyTasks } from '../../../infra/aws/aws.ts'
import type { Database } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import type { CompanyScope } from '../ingestion/index.ts'
import { lakeOf } from '../ingestion/index.ts'
import { staleSince, sweep } from '../orchestration/index.ts'
import { treatmentRun } from './schema.ts'
import type { TreatmentEnd } from './treatment-rows.ts'
import { stoppedEnd } from './treatment-rows.ts'

export type TreatmentSweepDeps = Readonly<{
  database: Database
  tasks: Pick<CopyTasks, 'find' | 'state' | 'result'>
  log: FailureLog
  /** The runs still in this Hub's start, which the sweep leaves alone. */
  starting: ReadonlySet<string>
  close(
    at: CompanyScope,
    run: TreatmentRunId,
    end: TreatmentEnd,
  ): Promise<'CLOSED' | 'ALREADY_CLOSED'>
}>

/** The sweep of the company's open treatment run. The close decides `STOPPED` when a person asked. */
export async function sweepTreatment(deps: TreatmentSweepDeps, at: CompanyScope): Promise<void> {
  const lake = await deps.database.read(at, (tx) => lakeOf(tx, at.companyId))
  await sweep<TreatmentRunId>({
    ...{ tasks: deps.tasks, log: deps.log, starting: deps.starting },
    where: lake?.where ?? null,
    async open() {
      const [open] = await deps.database.read(at, (tx) =>
        tx
          .select({
            id: treatmentRun.id,
            task: treatmentRun.task,
            stale: staleSince(treatmentRun.startedAt),
          })
          .from(treatmentRun)
          .where(isNull(treatmentRun.endedAt)),
      )
      return open === undefined ? undefined : { ...open, id: TreatmentRunId.parse(open.id) }
    },
    close: (run, stopped) =>
      deps.close(
        at,
        run,
        stopped === null ? { kind: 'LOST', cause: 'SWEEP' } : stoppedEnd(stopped, 'SWEEP'),
      ),
    said: 'TREATMENT_RUN_SWEPT',
    fields: { companyId: at.companyId },
  })
}

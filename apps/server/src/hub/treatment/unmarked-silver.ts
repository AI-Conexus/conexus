/**
 * A table can be unmarked, or its connection disconnected, while a run is writing it: the run's swap
 * then creates it again, with no row in the Hub. So the run's close first drops each `silver` table
 * it chose that no mark holds. The task has stopped by then, so nothing writes it after.
 */
import type { CompanyId, TreatmentRunId } from '@conexus/hub-api'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { LakeTables } from '../../platform/aws.ts'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { awsDown, companyScope, lakeOf, markedRowsOf } from '../copies/public.ts'
import { treatmentRun } from './tables.ts'
import { ModelName, modelTableOf } from './treat-task.ts'

type Deps = Readonly<{ database: Database; tables: LakeTables; log: FailureLog }>

/** With AWS out it throws, and the run stays open for the next close. */
export async function dropUnmarkedSilver(deps: Deps, companyId: CompanyId, run: TreatmentRunId) {
  const found = await deps.database.read(companyScope(companyId), async (tx) => {
    const [open] = await tx
      .select({ select: treatmentRun.select })
      .from(treatmentRun)
      .where(and(eq(treatmentRun.id, run), isNull(treatmentRun.endedAt)))
    if (open === undefined) return null
    const marked = new Set((await markedRowsOf(tx)).map((table) => table.silverName))
    const gone = z
      .array(ModelName)
      .parse(open.select)
      .map(modelTableOf)
      .filter((table) => table.layer === 'silver' && !marked.has(table.name))
    return { gone, lake: await lakeOf(tx, companyId) }
  })
  if (found === null || found.lake === null) return
  const { where, lakeId } = found.lake
  for (const { name } of found.gone) {
    const answer = await deps.tables.drop(where, lakeId, { namespace: 'silver', name })
    if (answer.kind !== 'DONE') awsDown(deps.log, { companyId }, 'DeleteTable', answer)
  }
}

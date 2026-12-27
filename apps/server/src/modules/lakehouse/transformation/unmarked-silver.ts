/**
 * A table can be unmarked, its connection disconnected, or its copy started again for another
 * account while a run is writing it: the run's swap then creates it again, with no row in the Hub or
 * with the old account's rows. So the run's close first drops each such `silver` table it chose,
 * with what a swap stopped half way leaves beside it. The task has stopped by then, so nothing
 * writes it after.
 */
import type { CompanyId, TreatmentRunId } from '@conexus/contracts'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import type { LakeTables } from '../../../infra/aws/aws.ts'
import type { Database } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import {
  awsDown,
  companyScope,
  lakeOf,
  markedRowsOf,
  restartedSilverSince,
} from '../ingestion/index.ts'
import { treatmentRun } from './schema.ts'
import { ModelName, modelTableOf } from './treat-task.ts'

/** The table, the new one a swap built (`0n_`) and the old one it renamed aside (`0v_`): `swap.py`. */
const SWAP_PREFIXES = ['', '0n_', '0v_'] as const

type Deps = Readonly<{ database: Database; tables: LakeTables; log: FailureLog }>

/** With AWS out it throws, and the run stays open for the next close. */
export async function dropUnmarkedSilver(deps: Deps, companyId: CompanyId, run: TreatmentRunId) {
  const found = await deps.database.read(companyScope(companyId), async (tx) => {
    const [open] = await tx
      .select({ select: treatmentRun.select, startedAt: treatmentRun.startedAt })
      .from(treatmentRun)
      .where(and(eq(treatmentRun.id, run), isNull(treatmentRun.endedAt)))
    if (open === undefined) return null
    const marked = new Set((await markedRowsOf(tx)).map((table) => table.silverName))
    const restarted = await restartedSilverSince(tx, open.startedAt)
    const gone = z
      .array(ModelName)
      .parse(open.select)
      .map(modelTableOf)
      .filter(
        (table) =>
          table.layer === 'silver' && (!marked.has(table.name) || restarted.has(table.name)),
      )
    return { gone, lake: await lakeOf(tx, companyId) }
  })
  if (found === null || found.lake === null) return
  const { where, lakeId } = found.lake
  const names = found.gone.flatMap(({ name }) => SWAP_PREFIXES.map((prefix) => `${prefix}${name}`))
  for (const name of names) {
    const answer = await deps.tables.drop(where, lakeId, { namespace: 'silver', name })
    if (answer.kind !== 'DONE') awsDown(deps.log, { companyId }, 'DeleteTable', answer)
  }
}

import type { CompanyId } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import type { ReadTx } from '../../platform/database.ts'
import type { BuiltTable } from './built-tables.ts'
import { builtTablesOf } from './built-tables.ts'
import { noticedTablesOf } from './noticed-tables.ts'
import type { TreatmentRouteDeps } from './routes.ts'
import { registerTreatmentRoutes } from './routes.ts'
import type { TreatmentRunDeps } from './treatment-run.ts'
import { createTreatmentRuns } from './treatment-run.ts'

export type { BuiltTable } from './built-tables.ts'
export { modelNamesOf } from './model-names.ts'
export { deleteCompanyTreatments, treatModelsOf } from './models.ts'
export type { LastStatus, ModelGraph } from './select.ts'
export { selection } from './select.ts'
export { readModelSql, tablesNamedIn } from './sql.ts'
export {
  ModelName,
  TREAT_TASK_SCHEMA,
  TreatTaskResult,
  TreatTaskSpec,
  treatTaskSchema,
} from './treat-task.ts'

/**
 * The treatment of the Hub: its routes and its runs, which share the copies' task and queue; the
 * copies reach the runs through `hooks`, given at the Hub's start (subjects do not import each other).
 */
export function createTreatment(deps: Omit<TreatmentRouteDeps, 'runs'> & TreatmentRunDeps) {
  const runs = createTreatmentRuns(deps)
  return Object.freeze({
    routes: (app: FastifyInstance) => registerTreatmentRoutes(app, { ...deps, runs }),
    hooks: runs.hooks,
    /** The tables a bell's notices name that still exist: the notifications read them (U7). */
    noticed: (tx: ReadTx, companyId: CompanyId, names: readonly string[]) =>
      noticedTablesOf(deps, tx, companyId, names),
    /** The treated and business tables a round has built in the lake: the lake's catalog lists them (card #1647). */
    built: (tx: ReadTx, companyId: CompanyId): Promise<readonly BuiltTable[]> =>
      builtTablesOf(deps, tx, companyId),
    sweepAll: runs.sweepAll,
    idle: runs.idle,
  })
}

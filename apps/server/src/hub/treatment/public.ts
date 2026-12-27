import type { CompanyId, ConnectionId, LakeTableName } from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import type { ReadTx } from '../../infra/database/database.ts'
import type { CopySource } from '../../modules/connectors/index.ts'
import { treatedNamesOf } from './lake-names.ts'
import type { TreatedTable } from './lake-tables.ts'
import {
  catalogTableIn,
  catalogTablesIn,
  tablesDerivedFrom,
  treatedTablesIn,
} from './lake-tables.ts'
import { noticedTablesOf } from './noticed-tables.ts'
import type { TreatmentRouteDeps } from './routes.ts'
import { registerTreatmentRoutes } from './routes.ts'
import type { TreatmentRunDeps } from './treatment-run.ts'
import { createTreatmentRuns } from './treatment-run.ts'

export { lakeNamesOf } from './lake-names.ts'
export type { TreatedTable } from './lake-tables.ts'
export { deleteCompanyTreatments, treatModelsOf } from './models.ts'
export type { LastStatus, ModelGraph } from './select.ts'
export { selection } from './select.ts'
export { readModelSql, renamedReads, tablesNamedIn } from './sql.ts'
export {
  ModelName,
  TREAT_TASK_SCHEMA,
  TreatTaskResult,
  TreatTaskSpec,
  treatTaskSchema,
} from './treat-task.ts'

type Treatment = ReturnType<typeof createTreatment>

/** What the copies read of a treatment made after them: its tables' names and the catalog's reads. */
export function copiesReadsOf(source: CopySource, treatment: () => Treatment) {
  return {
    treatedNames: (tx: ReadTx, companyId: CompanyId) => treatedNamesOf(source, tx, companyId),
    treatedCatalog: (...of: Parameters<Treatment['catalog']>) => treatment().catalog(...of),
    treatedTable: (...of: Parameters<Treatment['catalogTable']>) => treatment().catalogTable(...of),
  }
}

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
    /** The `silver` and `gold` tables the lake's catalog lists (card #1647). */
    tables: (tx: ReadTx, companyId: CompanyId): Promise<readonly TreatedTable[]> =>
      treatedTablesIn(deps, tx, companyId),
    /** The lake tables that hold what came from a connection, for who read it (card #2334). */
    derivedFrom: (tx: ReadTx, companyId: CompanyId, connectionId: ConnectionId) =>
      tablesDerivedFrom(deps, tx, companyId, connectionId),
    /** Every `silver` and `gold` table of the lake with its freshness, for the catalog (#2270). */
    catalog: (tx: ReadTx, companyId: CompanyId, readsTreatments: boolean) =>
      catalogTablesIn(deps, tx, companyId, readsTreatments),
    /** One `silver` or `gold` table with its columns, size and creation (#2271). */
    catalogTable: (
      tx: ReadTx,
      companyId: CompanyId,
      readsTreatments: boolean,
      layer: 'silver' | 'gold',
      name: LakeTableName,
    ) => catalogTableIn(deps, tx, companyId, readsTreatments, layer, name),
    sweepAll: runs.sweepAll,
    idle: runs.idle,
  })
}

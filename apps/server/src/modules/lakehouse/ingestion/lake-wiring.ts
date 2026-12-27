import { ConnectionId } from '@conexus/contracts'
import type { PublicationsOf } from '../../../hub/apps/public.ts'
import type { CopyQueue, CopyTasks, LakeStacks, LakeTables } from '../../../infra/aws/aws.ts'
import type { Config } from '../../../infra/config/config.ts'
import type { Database } from '../../../infra/database/database.ts'
import { databaseFailure } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { logFailure } from '../../../infra/failure.ts'
import type { IdentityPorts } from '../../../platform/identity/index.ts'
import type { CopySource } from '../../connectors/index.ts'
import { companiesWithConnections } from '../../connectors/index.ts'
import type { StartClock } from '../orchestration/index.ts'
import { MACHINE_CLOCK } from '../orchestration/index.ts'
import { declaringMarked } from './gone-tables.ts'
import type { TreatedCatalog, TreatedTableFacts } from './lake-catalog.ts'
import { createLakeClock } from './lake-clock.ts'
import type { TreatmentHooks } from './lake-close.ts'
import { companyScope } from './lake-close.ts'
import type { TreatedNames } from './lake-folders.ts'
import { layerFoldersOf } from './lake-folders.ts'
import { createLakeCopies } from './lake-routes.ts'
import { createLakeRuns } from './lake-run.ts'
import type { WriteDoor } from './lake-sweep.ts'
import { drainOnStart } from './lake-sweep.ts'
import { settleUnmarked, unfinishedOf } from './lake-unmark.ts'

/**
 * The lake copies of the Hub (step "A primeira cópia chega ao lago"): the rounds, with the queue's
 * consumer, over the copy's AWS ports and the connections' reach, the routes that write and run a
 * copy over those rounds, and the clock that starts the scheduled ones. The clock's start also deletes
 * the parameters old rounds left in AWS.
 */
export function lakeCopiesOf(deps: {
  database: Database
  identity: IdentityPorts
  log: FailureLog
  config: Pick<Config, 'aws'>
  copyTasks: CopyTasks
  copyQueue: CopyQueue
  lakeTables: LakeTables
  lakeStacks: LakeStacks
  source: CopySource
  apps: { publications: PublicationsOf }
  tuning?: { now?: (() => Date) | undefined }
  /** A test's clock for a leave's wait on its task's stop. */
  copyStopWait?: StartClock
  /** A test's clock for the pace of the start's pass over the left parameters. */
  copyStartPace?: StartClock
  /** The treatment, made after the copies; its runs end through the copies' queue. */
  treatment: () => TreatmentHooks
  treatedNames: TreatedNames
  treatedCatalog: TreatedCatalog
  treatedTable: TreatedTableFacts
}) {
  const { database, log, source } = deps
  function companies() {
    return companiesWithConnections(database)
  }
  const lakeRuns = createLakeRuns({
    ...{ database, log, source, tasks: deps.copyTasks, publications: deps.apps.publications },
    tables: deps.lakeTables,
    treatable: deps.config.aws.treatable,
    ...{ queue: deps.copyQueue, companies },
    treatment: deps.treatment,
    retrySet: () => void lakeClock.wake(),
  })
  const lakeClock = createLakeClock({
    ...{ database, log, companies, source },
    start: lakeRuns.iniciarRodada,
  })
  const lakeCopies = createLakeCopies({
    ...{ database, log, identity: deps.identity, runs: lakeRuns, clock: lakeClock },
    source: declaringMarked(source, database),
    ...{ tasks: deps.copyTasks, tables: deps.lakeTables, stacks: deps.lakeStacks },
    ...{ now: deps.tuning?.now, stopWait: deps.copyStopWait },
    treatable: deps.config.aws.treatable,
    ...{ treatedNames: deps.treatedNames, treatment: deps.treatment },
    treatedCatalog: deps.treatedCatalog,
    treatedTable: deps.treatedTable,
  })
  /** What a stop left unmarked and not dropped; a connection AWS refuses keeps its note. */
  async function finishAll() {
    const unmarking = { tables: deps.lakeTables, tasks: deps.copyTasks, log }
    for (const companyId of await companies()) {
      const scope = companyScope(companyId)
      const door: WriteDoor = (work) => database.command(scope, work)
      for (const { connectionId } of await database.read(scope, unfinishedOf)) {
        const at = { companyId, connectionId: ConnectionId.parse(connectionId) }
        await settleUnmarked(
          { ...unmarking, treatment: deps.treatment },
          door,
          at,
          lakeRuns.starting,
        ).catch((error: unknown) => logFailure(log, databaseFailure(error)))
      }
    }
  }
  /** The clock's start, then the pass over the left parameters, which nothing waits for. */
  async function start() {
    await finishAll()
    await lakeClock.start()
    void drainOnStart(
      { tasks: deps.copyTasks, log },
      { database, companies, skip: lakeRuns.starting, clock: deps.copyStartPace ?? MACHINE_CLOCK },
    ).catch((error: unknown) => logFailure(log, databaseFailure(error)))
  }
  const lakeFolders = layerFoldersOf(deps.treatedNames)
  return { lakeRuns, lakeCopies, lakeFolders, lakeClock: Object.freeze({ ...lakeClock, start }) }
}

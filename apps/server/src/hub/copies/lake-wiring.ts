import type { CompanyId } from '@conexus/hub-api'
import type { CopyQueue, CopyTasks, LakeStacks, LakeTables } from '../../platform/aws.ts'
import type { Config } from '../../platform/config.ts'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { PublicationsOf } from '../apps/public.ts'
import type { CopySource } from '../connectors/public.ts'
import { companiesWithConnections } from '../connectors/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import type { StartClock } from '../runs/public.ts'
import { createLakeClock } from './lake-clock.ts'
import type { TreatmentHooks } from './lake-close.ts'
import { createLakeCopies } from './lake-routes.ts'
import { createLakeRuns } from './lake-run.ts'

/**
 * The lake copies of the Hub (step "A primeira cópia chega ao lago"): the rounds, with the queue's
 * consumer, over the copy's AWS ports and the connections' reach, the routes that write and run a
 * copy over those rounds, and the clock that starts the scheduled ones.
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
  /** The treatment, made after the copies; its runs end through the copies' queue. */
  treatment: () => TreatmentHooks
  /** The lake's marks, made after the copies, told of each round closed. */
  lakeChanged: (companyId: CompanyId) => void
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
    ...{ treatment: deps.treatment, lakeChanged: deps.lakeChanged },
    retrySet: () => void lakeClock.wake(),
  })
  const lakeClock = createLakeClock({
    ...{ database, log, companies, source },
    start: lakeRuns.iniciarRodada,
  })
  const lakeCopies = createLakeCopies({
    ...{ database, log, source, identity: deps.identity, runs: lakeRuns, clock: lakeClock },
    ...{ tasks: deps.copyTasks, tables: deps.lakeTables, stacks: deps.lakeStacks },
    ...{ now: deps.tuning?.now, stopWait: deps.copyStopWait },
    treatable: deps.config.aws.treatable,
  })
  return { lakeRuns, lakeCopies, lakeClock }
}

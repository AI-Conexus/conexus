import type { CompanyId } from '@conexus/hub-api'
import { LakeRunId } from '@conexus/hub-api'
import { eq, isNull } from 'drizzle-orm'
import type { CopyQueue } from '../../platform/aws.ts'
import type { RunKind } from '../runs/public.ts'
import { createStopConsumer } from '../runs/public.ts'
import type { CloseDeps, TreatmentHooks } from './lake-close.ts'
import { closeLakeRun, companyScope, lakeOf, stoppedEnd } from './lake-close.ts'
import { lakeRun } from './tables.ts'

type CopyConsumerDeps = Omit<CloseDeps, 'watch' | 'treatment'> &
  Readonly<{
    queue: CopyQueue
    /** The companies with a connection, read by the Hub's own login. */
    companies: () => Promise<readonly CompanyId[]>
    /** The treatment, whose rounds stop into the same queue; none in a Hub without it. */
    treatment?: () => TreatmentHooks
  }>

/**
 * The consumer of ECS's stops with the copy's rounds on it, and the treatment's when the Hub has
 * one. A copy's message leaves the queue only once the round's parameter is deleted: the next
 * delivery closes it again, and past three deliveries the next start's sweep deletes it.
 */
export function createCopyConsumer(deps: CopyConsumerDeps) {
  const kind: RunKind = {
    openRuns: (companyId) =>
      deps.database.read(companyScope(companyId), (tx) =>
        tx.select({ id: lakeRun.id }).from(lakeRun).where(isNull(lakeRun.endedAt)),
      ),
    async has(companyId, run) {
      const rows = await deps.database.read(companyScope(companyId), (tx) =>
        tx.select({ id: lakeRun.id }).from(lakeRun).where(eq(lakeRun.id, run)),
      )
      return rows.length > 0
    },
    async closeStopped(companyId, run, stopped) {
      const closed = await closeLakeRun(
        { ...deps, watch: consumer.watch },
        companyScope(companyId),
        {
          run: LakeRunId.parse(run),
          ...stoppedEnd(stopped, 'ECS_STOPPED'),
        },
      )
      return closed.parameter === 'LEFT' ? 'REDELIVER' : 'ACKNOWLEDGE'
    },
  }
  const consumer = createStopConsumer({
    ...{ tasks: deps.tasks, queue: deps.queue, log: deps.log, companies: deps.companies },
    async where(companyId) {
      const lake = await deps.database.read(companyScope(companyId), (tx) => lakeOf(tx, companyId))
      return lake?.where ?? null
    },
    kinds() {
      const treatment = deps.treatment?.()
      return treatment === undefined ? [kind] : [kind, treatment.kind]
    },
  })
  return { consumer, kind }
}

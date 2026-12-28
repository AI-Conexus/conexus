import type { Agent } from '@mastra/core/agent'
import type { AgentController } from '@mastra/core/agent-controller'
import { Mastra } from '@mastra/core/mastra'
import type { MastraCompositeStore } from '@mastra/core/storage'
import type { AnyWorkflow, SchedulerConfig } from '@mastra/core/workflows'
import type { FailureLog } from '../../../infra/failure.ts'
import { HubLogger } from './logger.ts'
import { observabilityOf } from './observability.ts'
import { RETENTION_WORKFLOW, retentionOf } from './workflows/retention.ts'

export type { BuilderDeps } from '@conexus/agents'
export { BUILDER_ID, createBuilder, e2bMachines, HARNESS_APP_ID_KEY } from '@conexus/agents'
export { conversationThreads } from './conversation-threads.ts'
export { labDataAgent, labModels } from './lab/agent.ts'
export { labCalibration } from './lab/calibration.ts'
export { createComparisons } from './lab/comparisons.ts'
export { createDecide } from './lab/decide.ts'
export { createLab, createLabMastra } from './lab/lab.ts'
export { labLakePort } from './lab/lake-port.ts'
export type { LabJudgeRecord } from './lab/questions.ts'
export { labQuestions, seedQuestions } from './lab/questions.ts'
export { readComparison } from './lab/read.ts'
export { HubLogger } from './logger.ts'
export { AUTO, FOLLOW, hubModels } from './models.ts'
export { type MastraRouteKey, mountMastra } from './mount.ts'
export { createMastraStorage, RETENTION_DAYS } from './storage.ts'
export { mountStudio, studioAuth } from './studio.ts'
export { COPY_WORKFLOW, RETENTION_WORKFLOW, retentionOf, storageOf } from './workflows/retention.ts'

/** Ticks a schedule whose workflow is missing survives before Mastra deletes it. */
const MISSES_BEFORE_DELETE = 5

/** Mastra's scheduler, its publish failures (after its own retries) in the central log under a code of ours. */
export function schedulerOf(log: FailureLog, tickMs: number | undefined) {
  const config = {
    ...(tickMs === undefined ? {} : { tickIntervalMs: tickMs }),
    missesBeforeDelete: MISSES_BEFORE_DELETE,
    onError: (_error, context) =>
      log.error({ scheduleId: context.scheduleId }, 'SCHEDULE_PUBLISH_FAILED'),
  } satisfies SchedulerConfig
  return config
}

/**
 * The Hub's one `Mastra` (step 24.1, H1): every workflow under its id, on one store and one logger. Its scheduler ticks at Mastra's own interval unless a test shortens it.
 * Its traces, logs and metrics go to Mastra's own database (decision 0068); Mastra adds its
 * `SensitiveDataFilter` as the last span processor by itself.
 */
export function createMastra(deps: {
  storage: MastraCompositeStore
  log: FailureLog
  workflows?: Readonly<Record<string, AnyWorkflow>>
  agents?: Record<string, Agent>
  agentControllers?: Record<string, AgentController>
  schedulerTickMs: number | undefined
}): Mastra {
  return new Mastra({
    logger: new HubLogger(deps.log),
    storage: deps.storage,
    workflows: { ...deps.workflows, [RETENTION_WORKFLOW]: retentionOf({ log: deps.log }) },
    agents: deps.agents,
    agentControllers: deps.agentControllers,
    scheduler: schedulerOf(deps.log, deps.schedulerTickMs),
    // The card of Mastra's built-in MCP server answers without a session in development: off, so
    // every Studio route keeps asking for one (`@mastra/server` 1.91.0, `BUILTIN_MCP_SERVER_CARD_ROUTE`).
    server: { mcp: { card: false } },
    // `startWorkers()` starts a loop that restarts the runs a dead process left RUNNING, which
    // re-issues their paid model calls and reads the schedule table every minute (D27); the Hub
    // restarts nothing (`@mastra/core` 1.91.0 `mastra/index.d.ts:428-518`).
    recovery: { workflows: 'off' },
    observability: observabilityOf('conexus-hub'),
  })
}

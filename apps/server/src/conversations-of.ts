import type { LakeClock } from './harness/copy-clock/public.ts'
import { copyClockWorkflow, createLakeClock } from './harness/copy-clock/public.ts'
import type { ConversationReleaseScope } from './hub/conversations/public.ts'
import { createConversations } from './hub/conversations/public.ts'
import type { LakeRuns } from './hub/copies/public.ts'
import type { BuilderDeps } from './mastra/index.ts'
import {
  BUILDER_ID,
  COPY_WORKFLOW,
  conversationThreads,
  createBuilder,
  createMastra,
  createMastraStorage,
  storageOf,
} from './mastra/index.ts'
import type { Config } from './platform/config.ts'
import type { MastraPool } from './platform/database.ts'
import type { FailureLog } from './platform/failure.ts'

type ConversationsDeps = {
  mastraPool: MastraPool
  automationClock: Config['automationClock']
  lakeRuns: () => LakeRuns
  log: FailureLog
  builder: BuilderDeps
}

function lakeClockRun(deps: Pick<ConversationsDeps, 'lakeRuns' | 'log'>) {
  return copyClockWorkflow({
    start: (at, connection, cause) => deps.lakeRuns().iniciarRodada(at, connection, cause),
    log: deps.log,
  })
}

async function lakeStart(lakeRuns: LakeRuns, clock: LakeClock) {
  await clock.reconcile(await lakeRuns.scheduled())
  await lakeRuns.queue.start()
}

/**
 * The Hub's one `Mastra` on the pool of Mastra's own login (0010), which runs the lake's copy
 * clock and the retention of Mastra's tables, and registers the Builder: its controller starts at
 * `prepare`, and a close pauses the machines `Mastra.shutdown()` does not know. Its tables are made once at `prepare`, its workers
 * start after every subject is made, and a removal releases the lake clock's schedules.
 */
export function conversationsOf(deps: ConversationsDeps) {
  const { log } = deps
  const builder = createBuilder(deps.builder)
  const mastra = createMastra({
    storage: createMastraStorage(deps.mastraPool),
    log,
    agents: { [BUILDER_ID]: builder.agent },
    agentControllers: { [BUILDER_ID]: builder.controller },
    workflows: { [COPY_WORKFLOW]: lakeClockRun(deps) },
    schedulerTickMs: deps.automationClock?.schedulerTickMs,
  })
  const lakeClock = createLakeClock({ mastra, log })
  const conversations = Object.freeze({
    mastra,
    release: (scope: Parameters<typeof lakeClock.release>[0]) => lakeClock.release(scope),
    async prepare(): Promise<void> {
      await storageOf(mastra).init()
      log.info({}, 'MASTRA_STORAGE_READY')
      await builder.controller.init()
    },
    async start(): Promise<void> {
      await lakeStart(deps.lakeRuns(), lakeClock)
      await mastra.startWorkers()
      log.info({}, 'MASTRA_WORKERS_STARTED')
    },
    async settle(): Promise<void> {
      await mastra.getWorker('scheduler')?.stop()
    },
    async close(): Promise<void> {
      try {
        await builder.stop()
      } finally {
        await mastra.shutdown()
        await deps.lakeRuns().queue.stop()
      }
    },
  })
  return { conversations, lakeClock }
}

/** The people's conversations over Mastra's threads; a removal releases them there and in `conversations`. */
export function ownedConversationsOf(
  deps: Omit<Parameters<typeof createConversations>[0], 'threads'> & {
    conversations: ReturnType<typeof conversationsOf>['conversations']
  },
) {
  const { database, identity, conversations } = deps
  const owned = createConversations({
    ...{ database, identity, threads: conversationThreads(conversations.mastra) },
  })
  async function releaseConversations(scope: ConversationReleaseScope) {
    await owned.release(scope)
    await conversations.release(scope)
  }
  return { owned, releaseConversations }
}

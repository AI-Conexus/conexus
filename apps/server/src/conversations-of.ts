import { once } from 'node:events'
import type { Config } from './infra/config/config.ts'
import type { MastraPool } from './infra/database/database.ts'
import type { FailureLog } from './infra/failure.ts'
import { createConversations } from './modules/agents/conversations/index.ts'
import type { BuilderDeps } from './modules/agents/mastra/index.ts'
import {
  BUILDER_ID,
  conversationThreads,
  createBuilder,
  createMastra,
  createMastraStorage,
  storageOf,
} from './modules/agents/mastra/index.ts'
import type { LakeClock, LakeRuns } from './modules/lakehouse/ingestion/index.ts'

type ConversationsDeps = {
  mastraPool: MastraPool
  schedulerTickMs: Config['schedulerTickMs']
  lakeRuns: () => LakeRuns
  lakeClock: () => LakeClock
  log: FailureLog
  builder: BuilderDeps
}

/**
 * The Hub's one `Mastra` on the pool of Mastra's own login (0010), which runs the retention of
 * Mastra's tables and registers the Builder: its controller starts at `prepare`, and a close pauses
 * the machines `Mastra.shutdown()` does not know. Its tables are made once at `prepare`, its workers
 * start after every subject is made, and the Hub's start and end take the copies' queue and clock
 * with them.
 */
export function conversationsOf(deps: ConversationsDeps) {
  const { log } = deps
  const builder = createBuilder(deps.builder)
  const mastra = createMastra({
    storage: createMastraStorage(deps.mastraPool),
    log,
    agents: { [BUILDER_ID]: builder.agent },
    agentControllers: { [BUILDER_ID]: builder.controller },
    schedulerTickMs: deps.schedulerTickMs,
  })
  return Object.freeze({
    mastra,
    async prepare(): Promise<void> {
      await storageOf(mastra).init()
      log.info({}, 'MASTRA_STORAGE_READY')
      await builder.controller.init()
    },
    async start(): Promise<void> {
      await deps.lakeRuns().queue.start()
      try {
        await deps.lakeClock().start()
        await mastra.startWorkers()
      } catch (error) {
        // The queue's reader would keep a failed start's process alive, and Docker would not restart it.
        await deps.lakeRuns().queue.stop()
        throw error
      }
      log.info({}, 'MASTRA_WORKERS_STARTED')
    },
    async settle(bound: AbortSignal): Promise<void> {
      const cut = once(bound, 'abort')
      const clock = deps.lakeClock().stop()
      await mastra.getWorker('scheduler')?.stop()
      // A round opened and not yet started in AWS is lost if the process ends here.
      await Promise.race([clock.then(() => deps.lakeRuns().idle()), cut])
    },
    async close(): Promise<void> {
      await deps.lakeClock().stop()
      try {
        await builder.stop()
      } finally {
        await mastra.shutdown()
        await deps.lakeRuns().queue.stop()
      }
    },
  })
}

/** The people's conversations over Mastra's threads; a removal releases them. */
export function ownedConversationsOf(
  deps: Omit<Parameters<typeof createConversations>[0], 'threads'> & {
    conversations: ReturnType<typeof conversationsOf>
  },
) {
  const { database, identity, conversations } = deps
  const owned = createConversations({
    ...{ database, identity, threads: conversationThreads(conversations.mastra) },
  })
  return { owned, releaseConversations: owned.release }
}

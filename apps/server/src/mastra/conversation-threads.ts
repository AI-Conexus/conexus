import type { ConversationId } from '@conexus/contracts'
import type { Mastra } from '@mastra/core/mastra'
import type { MastraCompositeStore } from '@mastra/core/storage'
import { getSnapshotMemoryInfo } from '@mastra/core/storage'
import type { ConversationThreads, ResourceId } from '../hub/conversations/public.ts'

// The state types the Builder's native tools write to `mastra_thread_state`: the task list of the
// `task_*` tools and the goal (`@mastra/core` 1.91.0 `state-processor-41ac8d52.js:9,224-251,636`).
const THREAD_STATE_TYPES = ['task', 'goal'] as const

/** Lists with no `perPage` come whole; a conversation's few rows need no page. */
async function forgetThreadState(storage: MastraCompositeStore, threadId: ConversationId) {
  const store = await storage.getStore('threadState')
  for (const type of THREAD_STATE_TYPES) await store?.deleteState({ threadId, type })
}

/**
 * A suspended run (`ask_user`, `submit_plan`) is saved by default. The `resourceId` is the person's
 * in the Projeto, shared by all their conversations, so each run's own thread is checked before it
 * goes: the filter by thread is best effort (`@mastra/core` `storage/types.d.ts:166-179`).
 */
async function forgetSuspendedRuns(
  storage: MastraCompositeStore,
  conversation: { id: ConversationId; resourceId: ResourceId },
) {
  const workflows = await storage.getStore('workflows')
  if (workflows === undefined) return
  const { runs } = await workflows.listWorkflowRuns({
    resourceId: conversation.resourceId,
    threadId: conversation.id,
  })
  for (const run of runs) {
    if (
      getSnapshotMemoryInfo(typeof run.snapshot === 'string' ? undefined : run.snapshot)
        ?.threadId !== conversation.id
    )
      continue
    await workflows.deleteWorkflowRunById({ runId: run.runId, workflowName: run.workflowName })
  }
}

/** One by one: `deleteTasks({ threadId })` ignores the thread in Postgres (`@mastra/pg` 1.41.1). */
async function forgetBackgroundTasks(storage: MastraCompositeStore, threadId: ConversationId) {
  const store = await storage.getStore('backgroundTasks')
  if (store === undefined) return
  const { tasks } = await store.listTasks({ threadId })
  for (const task of tasks) await store.deleteTask(task.id)
}

/**
 * What leaving a conversation asks of Mastra, each step by its native call and idempotent. The
 * thread goes last, so a repeat after a failure finds everything again.
 */
export function conversationThreads(mastra: Mastra): ConversationThreads {
  return {
    async forget({ id, agent, resourceId }) {
      const controller = mastra.getAgentController(agent)
      const storage = mastra.getStorage()
      if (controller === undefined || storage === undefined)
        throw new Error(`CONVERSATION_AGENT_MISSING: ${agent}`)
      const memory = await mastra.getAgent(agent).getMemory()
      if (memory === undefined) throw new Error(`CONVERSATION_AGENT_MISSING: ${agent}`)
      await controller.deleteSession({ sessionId: id })
      await forgetThreadState(storage, id)
      await forgetSuspendedRuns(storage, { id, resourceId })
      await forgetBackgroundTasks(storage, id)
      await memory.deleteThread(id)
      // `deleteThread` clears the observational memory after the thread, by the thread's own
      // resourceId: a fall between the two leaves it, and a repeat no longer finds the thread.
      const memoryStore = await storage.getStore('memory')
      await memoryStore?.clearObservationalMemory(id, resourceId)
    },
  }
}

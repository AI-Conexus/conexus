import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CompanyId, ConversationId, PersonId, ProjectId } from '@conexus/contracts'
import { Agent } from '@mastra/core/agent'
import { AgentController } from '@mastra/core/agent-controller'
import { Mastra } from '@mastra/core/mastra'
import { Memory } from '@mastra/memory'
import { createTestDatabase } from '../../../testing/test-database.ts'
import { resourceIdOf } from '../conversations/index.ts'
import { conversationThreads, createMastraStorage } from './index.ts'

const RESOURCE = resourceIdOf({
  companyId: CompanyId.parse('c'.repeat(32)),
  projectId: ProjectId.parse('p'.repeat(32)),
  personId: PersonId.parse('person-x'),
})

async function laboratory(t: TestContext, registered = true) {
  const { mastraPool } = await createTestDatabase(t)
  const storage = createMastraStorage(mastraPool)
  const memory = new Memory({ options: { generateTitle: false } })
  const agent = new Agent({
    id: 'builder',
    name: 'Builder',
    instructions: 'x',
    model: 'openai/gpt-5',
    memory,
  })
  const controller = new AgentController({
    id: 'builder-controller',
    agent,
    storage,
    modes: [{ id: 'build', name: 'Build', metadata: { default: true } }],
  })
  const mastra = new Mastra({
    storage,
    ...(registered
      ? { agents: { builder: agent }, agentControllers: { builder: controller } }
      : {}),
  })
  await storage.init()
  if (registered) await controller.init()
  return { mastra, storage, memory, controller, pool: mastraPool }
}

type Lab = Awaited<ReturnType<typeof laboratory>>

/** One conversation's rows in every Mastra table that holds a thread, by the native door of each. */
async function seed(lab: Lab, id: string) {
  const { controller, memory, storage } = lab
  await controller.createSession({ id, threadId: id, resourceId: RESOURCE })
  await memory.saveMessages({
    messages: [
      {
        id: randomUUID(),
        role: 'user',
        createdAt: new Date(),
        threadId: id,
        resourceId: RESOURCE,
        content: { format: 2, parts: [{ type: 'text', text: `oi ${id}` }] },
      },
    ],
  })
  const memoryStore = await storage.getStore('memory')
  await memoryStore?.initializeObservationalMemory({
    threadId: id,
    resourceId: RESOURCE,
    scope: 'thread',
    config: {},
  })
  const threadState = await storage.getStore('threadState')
  await threadState?.setState({ threadId: id, type: 'task', value: [{ content: id }] })
  await threadState?.setState({ threadId: id, type: 'goal', value: { text: id } })
  const workflows = await storage.getStore('workflows')
  await workflows?.persistWorkflowSnapshot({
    workflowName: 'agentic-loop',
    runId: randomUUID(),
    resourceId: RESOURCE,
    snapshot: {
      runId: randomUUID(),
      status: 'suspended',
      value: {},
      context: {
        'agentic-loop': {
          status: 'suspended',
          payload: {},
          suspendPayload: {
            __streamState: { messageList: { memoryInfo: { threadId: id, resourceId: RESOURCE } } },
          },
          startedAt: Date.now(),
          suspendedAt: Date.now(),
        },
      },
      serializedStepGraph: [],
      activePaths: [],
      activeStepsPath: {},
      suspendedPaths: {},
      resumeLabels: {},
      waitingPaths: {},
      timestamp: Date.now(),
    },
  })
  const tasks = await storage.getStore('backgroundTasks')
  await tasks?.createTask({
    id: randomUUID(),
    status: 'completed',
    toolName: 'x',
    toolCallId: randomUUID(),
    args: {},
    agentId: 'builder',
    threadId: id,
    resourceId: RESOURCE,
    runId: randomUUID(),
    createdAt: new Date(),
    retryCount: 0,
    maxRetries: 0,
    timeoutMs: 1_000,
  })
}

function quoted(name: string) {
  return `"${name.replaceAll('"', '""')}"`
}

/**
 * Rows that name `id` in every table of Mastra's schema that has a thread or a resource column, read
 * from the catalog and not from a list: a table a Mastra upgrade adds is swept too.
 */
async function sweep(lab: Lab, id: string) {
  const { rows: columns } = await lab.pool.query<{ table: string }>(
    `select distinct table_name as "table" from information_schema.columns
      where table_schema = 'mastra'
        and lower(column_name) in ('threadid', 'thread_id', 'resourceid', 'resource_id')`,
  )
  const found: Record<string, number> = {}
  for (const { table } of columns) {
    const { rows } = await lab.pool.query<{ n: string }>(
      `select count(*) as n from mastra.${quoted(table)} as row where to_jsonb(row)::text like $1`,
      [`%${id}%`],
    )
    found[table] = Number(rows[0]?.n)
  }
  return found
}

test('forget apaga A em toda tabela do Mastra com thread ou resource, e deixa B', async (t) => {
  const lab = await laboratory(t)
  const [a, b] = [ConversationId.parse(randomUUID()), ConversationId.parse(randomUUID())]
  await seed(lab, a)
  await seed(lab, b)
  const beforeA = await sweep(lab, a)
  const beforeB = await sweep(lab, b)
  for (const table of [
    'mastra_threads',
    'mastra_messages',
    'mastra_observational_memory',
    'mastra_thread_state',
    'mastra_workflow_snapshot',
    'mastra_background_tasks',
  ])
    assert.ok((beforeA[table] ?? 0) > 0, `${table} seeded`)
  assert.ok(await lab.controller.getSession(a))

  const threads = conversationThreads(lab.mastra)
  await threads.forget({ id: a, agent: 'builder', resourceId: RESOURCE })

  const afterA = await sweep(lab, a)
  assert.deepEqual(
    Object.entries(afterA).filter(([, rows]) => rows > 0),
    [],
    'no table keeps a row of A',
  )
  assert.deepEqual(await sweep(lab, b), beforeB, 'B is whole')
  assert.equal(await lab.controller.getSession(a), undefined)
  assert.ok(await lab.controller.getSession(b))

  await threads.forget({ id: a, agent: 'builder', resourceId: RESOURCE })
})

test('forget sem o agente registrado lança CONVERSATION_AGENT_MISSING', async (t) => {
  const lab = await laboratory(t, false)
  await assert.rejects(
    conversationThreads(lab.mastra).forget({
      id: ConversationId.parse(randomUUID()),
      agent: 'builder',
      resourceId: RESOURCE,
    }),
    /CONVERSATION_AGENT_MISSING: builder/,
  )
})

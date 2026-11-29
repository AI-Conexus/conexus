import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { TestContext } from 'node:test'
import type { ModelWithRetries } from '@mastra/core/agent'
import type { AgentController } from '@mastra/core/agent-controller'
import type { MastraModelConfig } from '@mastra/core/llm'
import { Mastra } from '@mastra/core/mastra'
import { MASTRA_RESOURCE_ID_KEY, RequestContext } from '@mastra/core/request-context'
import { InMemoryStore } from '@mastra/core/storage'
import { createMockModel } from '@mastra/core/test-utils/llm-mock'
import { createTool, submitPlanTool } from '@mastra/core/tools'
import { z } from 'zod'
import { plantAnthropic } from '../../../platform/test-anthropic.ts'
import { BUILDER_ID, createBuilder } from './controller.ts'
import { PLAN_MODE_AVAILABLE_TOOLS } from './modes/plan.ts'
import { createLocalMachines, stoppable } from './testing/local-machines.ts'
import type { LocalMachines } from './testing/local-machines.ts'
import { HARNESS_APP_ID_KEY } from './types.ts'
import type { ConversationOwner, HarnessModels, ModelCall } from './types.ts'

let machines: LocalMachines
const stops: (() => Promise<void>)[] = []

before(async () => {
  machines = await createLocalMachines()
})

after(async () => {
  await Promise.all(stops.map((stop) => stop()))
  await machines.dispose()
})

const hostTool = createTool({
  id: 'publish',
  description: 'Test publish',
  inputSchema: z.object({}),
  execute: async () => ({ ok: true }),
})

function modelsOf(given: HarnessModels = {}): Required<HarnessModels> {
  return {
    defaultFor: () => 'anthropic/claude-sonnet-5-5',
    resolve: (modelId) => modelId,
    memoryFor: () => ({
      observer: 'anthropic/claude-haiku-5-5',
      reflector: 'anthropic/claude-haiku-5-5',
    }),
    ...given,
  }
}

function build(given: HarnessModels = {}) {
  const built = createBuilder({
    machine: machines.factory,
    models: modelsOf(given),
    tools: { publish: hostTool },
    plansDir: '.conexus/plans',
  })
  stops.push(built.stop)
  return built
}

async function boot(given: HarnessModels = {}) {
  const built = build(given)
  new Mastra({
    agents: { [BUILDER_ID]: built.agent },
    agentControllers: { [BUILDER_ID]: built.controller },
    storage: new InMemoryStore(),
  })
  await built.controller.init()
  return built
}

function requestContextFor(appId: string): RequestContext {
  const requestContext = new RequestContext()
  requestContext.set(HARNESS_APP_ID_KEY, appId)
  return requestContext
}

function requestContextInATurn(appId: string): RequestContext {
  const requestContext = requestContextFor(appId)
  requestContext.set(MASTRA_RESOURCE_ID_KEY, 'resource')
  requestContext.set('controller', {
    resourceId: 'resource',
    sessionId: 'session',
    session: { modelId: 'anthropic/claude-sonnet-5-5' },
  })
  return requestContext
}

function mockModel(onStream: () => void) {
  const model = createMockModel({ mockText: 'ok', version: 'v2', spyStream: onStream })
  Object.defineProperty(model, 'provider', { value: 'anthropic' })
  return model
}

async function until(done: () => boolean, ms = 10_000) {
  const limit = Date.now() + ms
  while (!done()) {
    if (Date.now() > limit) throw new Error('the condition did not come true in time')
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

describe('createBuilder', () => {
  test('gives the agent the controller tools, the web tools, preview_url and the host tools', async () => {
    const { agent } = build()

    const tools = await agent.listTools({ requestContext: requestContextInATurn('a') })

    assert.deepEqual(
      Object.keys(tools).sort(),
      [
        'ask_user',
        'submit_plan',
        'task_write',
        'task_update',
        'task_complete',
        'task_check',
        'web_search',
        'web_fetch',
        'preview_url',
        'publish',
      ].sort(),
    )
  })

  test('keeps submit_plan on the agent, which is what the Studio plan card route looks for', async () => {
    const { agent } = build()

    const tools = await agent.listTools({ requestContext: requestContextInATurn('a') })

    assert.ok(Object.values(tools).some((tool) => 'id' in tool && tool.id === submitPlanTool.id))
  })

  test('registers the agent and the controller under the same id', () => {
    const { agent, controller } = build()

    assert.equal(agent.id, BUILDER_ID)
    assert.equal(controller.id, BUILDER_ID)
  })

  test('starts in build mode and plan transitions to build without the terminal tool', () => {
    const { controller } = build()

    const modes = controller.listModes()
    const plan = modes.find((mode) => mode.id === 'plan')

    assert.deepEqual(modes.map((mode) => mode.id).sort(), ['build', 'plan'])
    assert.equal(plan?.transitionsTo, 'build')
    assert.ok(!plan?.availableTools?.includes('mastra_workspace_execute_command'))
  })

  test('init runs once the host has built its Mastra, and runs twice without harm', async () => {
    const { controller } = await boot({ defaultFor: () => 'host/default' })

    await controller.init()

    const session = await controller.createSession({ requestContext: requestContextFor('a') })
    assert.equal(session.model.get(), 'host/default')
  })

  test('stop pauses the machines the conversations opened, and can run twice', async (t) => {
    const stopped: string[] = []
    const factory = machines.factory
    const { controller, stop } = createBuilder({
      machine: (ctx) => {
        const machine = factory(ctx)
        t.mock.method(stoppable(machine.sandbox), 'stop', async () => {
          stopped.push(ctx.appId)
        })
        return machine
      },
      models: modelsOf({ resolve: () => mockModel(() => {}) }),
    })
    new Mastra({ agentControllers: { [BUILDER_ID]: controller }, storage: new InMemoryStore() })
    await controller.init()
    const requestContext = requestContextFor('stop-app')
    const session = await controller.createSession({ requestContext })
    await session.sendMessage({ content: 'hello', requestContext })
    const created = machines.created.filter((appId) => appId === 'stop-app')
    assert.ok(created.length > 0)

    await stop()
    await stop()

    assert.deepEqual(stopped, ['stop-app'])
  })
})

describe('createBuilder in a controller session', () => {
  async function streamOptionsSeenByTheModel(modeId: string) {
    let streamOptions:
      | { tools?: { name: string }[]; providerOptions?: Record<string, unknown> }
      | undefined
    const model = createMockModel({
      mockText: 'ok',
      version: 'v2',
      spyStream: (options) => {
        streamOptions = options
      },
    })
    Object.defineProperty(model, 'provider', { value: 'anthropic' })
    const { controller } = await boot({ defaultFor: () => 'test/model', resolve: () => model })
    const requestContext = requestContextFor('a')
    const session = await controller.createSession({ requestContext })
    await session.mode.switch({ modeId })

    await session.sendMessage({ content: 'hello', requestContext })

    return streamOptions
  }

  async function toolsSeenByTheModel(modeId: string): Promise<string[]> {
    return ((await streamOptionsSeenByTheModel(modeId))?.tools ?? []).map((tool) => tool.name)
  }

  for (const modeId of ['plan', 'build']) {
    test(`asks Anthropic to drop thinking blocks bound to another tools list in ${modeId} mode`, async () => {
      const options = await streamOptionsSeenByTheModel(modeId)

      assert.deepEqual(Object(options?.providerOptions).anthropic.thinking, {
        type: 'adaptive',
        blockBinding: { prefixMismatchBehavior: 'drop_block' },
      })
    })
  }

  test('shows the model each tool once in build mode, with the workspace, skill and host tools', async () => {
    const names = await toolsSeenByTheModel('build')

    assert.equal(new Set(names).size, names.length)
    for (const name of [
      'ask_user',
      'submit_plan',
      'task_write',
      'web_fetch',
      'preview_url',
      'publish',
      'skill',
      'mastra_workspace_write_file',
      'mastra_workspace_execute_command',
    ]) {
      assert.ok(names.includes(name), `missing ${name}`)
    }
  })

  test('shows the model only the plan tools in plan mode, without the terminal', async () => {
    const names = await toolsSeenByTheModel('plan')

    assert.ok(names.includes('submit_plan'))
    assert.ok(names.includes('mastra_workspace_write_file'))
    assert.ok(!names.includes('mastra_workspace_execute_command'))
    assert.ok(!names.includes('preview_url'))
    assert.ok(!names.includes('publish'))
    assert.ok(names.every((name) => PLAN_MODE_AVAILABLE_TOOLS.includes(name)))
  })
})

describe('model per conversation', () => {
  interface Seen {
    resolved: { modelId: string; call: ModelCall }[]
    calls: string[]
    defaults: ConversationOwner[]
  }

  class ModelNotAllowed extends Error {}

  async function bootBuilder(options: Pick<HarnessModels, 'defaultFor' | 'resolve'> = {}) {
    const seen: Seen = { resolved: [], calls: [], defaults: [] }
    const models = new Map<string, MastraModelConfig>()
    const modelFor = (modelId: string) => {
      let model = models.get(modelId)
      if (!model) {
        model = mockModel(() => seen.calls.push(modelId))
        models.set(modelId, model)
      }
      return model
    }
    const { controller } = await boot({
      defaultFor:
        options.defaultFor ??
        ((owner) => {
          seen.defaults.push(owner)
          return 'host/default'
        }),
      resolve:
        options.resolve ??
        ((modelId, call) => {
          seen.resolved.push({ modelId, call })
          return modelFor(modelId)
        }),
    })
    return { controller, seen }
  }

  type Session = Awaited<ReturnType<AgentController['createSession']>>

  async function talk(session: Session, requestContext: RequestContext) {
    await session.sendMessage({ content: 'hello', requestContext })
  }

  test('starts a new conversation on the default of its owner, and the turn runs there', async () => {
    const { controller, seen } = await bootBuilder({
      defaultFor: ({ resourceId }) => `host/default-of-${resourceId}`,
    })
    const sessions: Session[] = []
    for (const appId of ['a', 'b']) {
      const requestContext = requestContextFor(appId)
      const session = await controller.createSession({
        requestContext,
        id: `session-${appId}`,
        resourceId: `company:c1:person:${appId}`,
      })
      sessions.push(session)
      await talk(session, requestContext)
    }

    assert.deepEqual(
      sessions.map((session) => session.model.get()),
      ['host/default-of-company:c1:person:a', 'host/default-of-company:c1:person:b'],
    )
    assert.deepEqual(seen.calls, [
      'host/default-of-company:c1:person:a',
      'host/default-of-company:c1:person:b',
    ])
  })

  test('asks the default with the resource and the session of the conversation', async () => {
    const { controller, seen } = await bootBuilder()

    await controller.createSession({
      requestContext: requestContextFor('a'),
      id: 'session-1',
      resourceId: 'company:c1:person:p1',
    })

    assert.deepEqual(seen.defaults, [
      { resourceId: 'company:c1:person:p1', sessionId: 'session-1' },
    ])
  })

  test('runs the next turn on the model the session switched to', async () => {
    const { controller, seen } = await bootBuilder()
    const requestContext = requestContextFor('a')
    const session = await controller.createSession({ requestContext })
    await talk(session, requestContext)

    await session.model.switch('host/chosen')
    await talk(session, requestContext)

    assert.deepEqual(seen.calls, ['host/default', 'host/chosen'])
  })

  test('keeps the chosen model when the conversation is resumed, without asking the default again', async () => {
    const { controller, seen } = await bootBuilder()
    const requestContext = requestContextFor('a')
    const first = await controller.createSession({ requestContext, id: 'first' })
    await first.model.switch('host/chosen')
    const threadId = first.thread.getId()
    await controller.deleteSession({ sessionId: 'first' })

    const second = await controller.createSession({
      requestContext,
      id: 'second',
      threadId: threadId ?? undefined,
    })
    await talk(second, requestContext)

    assert.deepEqual(seen.calls, ['host/chosen'])
    assert.equal(seen.defaults.length, 1)
  })

  test('does not change a conversation when the default of its owner changes later', async () => {
    let current = 'host/default-a'
    const { controller, seen } = await bootBuilder({ defaultFor: () => current })
    const requestContext = requestContextFor('a')
    const first = await controller.createSession({ requestContext, id: 'first' })
    const threadId = first.thread.getId()
    await controller.deleteSession({ sessionId: 'first' })
    current = 'host/default-b'

    const second = await controller.createSession({
      requestContext,
      id: 'second',
      threadId: threadId ?? undefined,
    })
    await talk(second, requestContext)

    assert.deepEqual(seen.calls, ['host/default-a'])
  })

  test('starts a new thread of the same session on the default again', async () => {
    const { controller, seen } = await bootBuilder()
    const requestContext = requestContextFor('a')
    const session = await controller.createSession({ requestContext })
    await session.model.switch('host/chosen')

    await session.thread.create({ requestContext })
    await talk(session, requestContext)

    assert.deepEqual(seen.calls, ['host/default'])
  })

  test('refuses to run a model that resolve rejects, with the error resolve threw', async () => {
    const refused = new ModelNotAllowed('not allowed')
    let allowed = true
    const calls: string[] = []
    const { controller } = await bootBuilder({
      resolve: (modelId) => {
        if (!allowed) throw refused
        return mockModel(() => calls.push(modelId))
      },
    })
    const requestContext = requestContextFor('a')
    const session = await controller.createSession({ requestContext })
    await talk(session, requestContext)
    allowed = false

    await assert.rejects(talk(session, requestContext), (error) => error === refused)
    assert.deepEqual(calls, ['host/default'])
  })

  test('runs nothing when the default could not seed the conversation', async () => {
    const { controller, seen } = await bootBuilder({
      defaultFor: () => {
        throw new Error('no account serves a model')
      },
    })
    const requestContext = requestContextFor('a')
    const session = await controller.createSession({ requestContext })

    assert.equal(session.model.hasSelection(), false)
    await assert.rejects(talk(session, requestContext), /no model/)
    assert.deepEqual(seen.calls, [])
  })

  test('hands resolve the id and the owner of the conversation', async () => {
    const { controller, seen } = await bootBuilder()
    const requestContext = requestContextFor('a')
    const session = await controller.createSession({
      requestContext,
      id: 'session-1',
      resourceId: 'company:c1:person:p1',
    })
    await session.model.switch('host/chosen')

    await talk(session, requestContext)

    assert.ok(seen.resolved.length > 0)
    for (const { modelId, call } of seen.resolved) {
      assert.equal(modelId, 'host/chosen')
      assert.equal(call.resourceId, 'company:c1:person:p1')
      assert.equal(call.requestContext.get(HARNESS_APP_ID_KEY), 'a')
    }
  })

  describe('rotating accounts with a list of models', () => {
    class RateLimited extends Error {
      readonly statusCode = 429
      readonly isRetryable = true
    }

    function account(
      id: string,
      behavior: 'serves' | 'rate-limited',
      calls: string[],
    ): ModelWithRetries {
      const model = createMockModel({
        mockText: `served by ${id}`,
        version: 'v2',
        spyStream: () => calls.push(id),
      })
      Object.defineProperty(model, 'provider', { value: 'anthropic' })
      if (behavior === 'rate-limited') {
        model.doStream = async () => {
          calls.push(id)
          throw new RateLimited('429 too many requests')
        }
      }
      return { id, model, maxRetries: 0 }
    }

    async function turnOn(accounts: ModelWithRetries[]): Promise<string> {
      const { controller } = await boot({
        defaultFor: () => 'host/default',
        resolve: () => accounts,
      })
      const requestContext = requestContextFor('a')
      const session = await controller.createSession({ requestContext })
      const updates: string[] = []
      session.subscribe((event) => {
        if (event.type === 'message_update') updates.push(JSON.stringify(event))
      })
      await session.sendMessage({ content: 'hello', requestContext })
      return updates.join('\n')
    }

    test('serves the turn from the next account when the first answers 429, and leaves the third alone', {
      timeout: 30_000,
    }, async () => {
      const calls: string[] = []

      const transcript = await turnOn([
        account('account-1', 'rate-limited', calls),
        account('account-2', 'serves', calls),
        account('account-3', 'serves', calls),
      ])

      assert.ok(transcript.includes('served by account-2'))
      assert.ok(calls.includes('account-1'))
      assert.ok(!calls.includes('account-3'))
    })

    test('does not touch the next account while the first one serves', async () => {
      const calls: string[] = []

      await turnOn([account('account-1', 'serves', calls), account('account-2', 'serves', calls)])

      assert.deepEqual(calls, ['account-1'])
    })
  })

  test('asks the host for the memory models of the owner when observation runs, and resolves them', {
    timeout: 30_000,
  }, async () => {
    const asked: unknown[] = []
    const resolvedMemory: { modelId: string; call: ModelCall }[] = []
    const { controller } = await boot({
      defaultFor: () => 'host/default',
      memoryFor: (owner) => {
        asked.push(owner)
        return { observer: 'host/observer', reflector: 'host/reflector' }
      },
      resolve: (modelId, call) => {
        if (modelId === 'host/observer' || modelId === 'host/reflector') {
          resolvedMemory.push({ modelId, call })
          throw new Error('the test only reads who the host was asked about')
        }
        return mockModel(() => {})
      },
    })
    const requestContext = requestContextFor('a')
    const session = await controller.createSession({
      requestContext,
      resourceId: 'company:c1:person:p1',
    })

    await session.sendMessage({ content: 'lorem ipsum '.repeat(40_000), requestContext })

    await until(() => resolvedMemory.length > 0)
    assert.deepEqual(asked[0], { resourceId: 'company:c1:person:p1' })
    assert.equal(resolvedMemory[0]?.modelId, 'host/observer')
    assert.equal(resolvedMemory[0]?.call.resourceId, 'company:c1:person:p1')
  })
})

describe('prompt cache of the builder', () => {
  const MODEL_ID = 'claude-sonnet-5-5'

  function withApiKey(t: TestContext) {
    const previous = process.env.ANTHROPIC_API_KEY
    process.env.ANTHROPIC_API_KEY = 'sk-ant-fake-local-proof'
    t.after(() => {
      if (previous === undefined) delete process.env.ANTHROPIC_API_KEY
      else process.env.ANTHROPIC_API_KEY = previous
    })
  }

  for (const modeId of ['build', 'plan']) {
    test(`asks Anthropic to cache the prompt for one hour in ${modeId} mode`, async (t) => {
      withApiKey(t)
      const anthropic = plantAnthropic(t, () => ({ kind: 'text', text: 'ok' }))
      const { controller } = await boot()
      const requestContext = requestContextFor('a')
      const session = await controller.createSession({ requestContext })
      await session.mode.switch({ modeId })

      await session.sendMessage({ content: 'hello', requestContext })

      const turn = anthropic.sent.filter((sent) => sent.model === MODEL_ID)
      assert.ok(turn.length > 0)
      for (const sent of turn)
        assert.deepEqual(Object(sent.body).cache_control, { type: 'ephemeral', ttl: '1h' })
    })
  }
})

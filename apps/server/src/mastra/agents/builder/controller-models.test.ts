import assert from 'node:assert/strict'
import { describe, mock, test } from 'node:test'
import type { ModelWithRetries } from '@mastra/core/agent'
import type { AgentController } from '@mastra/core/agent-controller'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { RequestContext } from '@mastra/core/request-context'
import { createMockModel } from '@mastra/core/test-utils/llm-mock'
import { boot, mockModel, requestContextFor, until } from './test-builder.ts'
import type { ConversationOwner, HarnessModels, ModelCall } from './types.ts'
import { HARNESS_APP_ID_KEY } from './types.ts'

type Seen = {
  resolved: { modelId: string; call: ModelCall }[]
  calls: string[]
  defaults: ConversationOwner[]
}

class ModelNotAllowed extends Error {}

async function bootBuilder(options: Pick<HarnessModels, 'defaultFor' | 'resolve'> = {}) {
  const seen: Seen = { resolved: [], calls: [], defaults: [] }
  const models = new Map<string, MastraModelConfig>()
  function modelFor(modelId: string) {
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

  assert.deepEqual(seen.defaults, [{ resourceId: 'company:c1:person:p1', sessionId: 'session-1' }])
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
  // Mastra's controller reports the listener's error with `console.error`; the raw line fails the reporter.
  const reported = mock.method(console, 'error', () => undefined)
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
  assert.match(String(reported.mock.calls[0]?.arguments[1]), /no account serves a model/)
  reported.mock.restore()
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
      return mockModel(() => undefined)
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

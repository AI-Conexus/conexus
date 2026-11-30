import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { ModelWithRetries } from '@mastra/core/agent'
import { MASTRA_RESOURCE_ID_KEY, RequestContext } from '@mastra/core/request-context'
import { InMemoryStore } from '@mastra/core/storage'
import type { DynamicArgument } from '@mastra/core/types'
import { createBuilderMemory } from './memory.ts'
import { memoryModels } from './model.ts'
import type { HarnessModel } from './types.ts'

const noModels = {
  resolve: (modelId: string) => modelId,
  memoryFor: () => ({ observer: 'o', reflector: 'r' }),
}

async function ask(
  model: DynamicArgument<HarnessModel>,
  requestContext: RequestContext,
): Promise<HarnessModel> {
  if (typeof model !== 'function') throw new Error('expected a model function')
  return model({ requestContext })
}

function inACall(resourceId: string): RequestContext {
  const requestContext = new RequestContext()
  requestContext.set(MASTRA_RESOURCE_ID_KEY, resourceId)
  return requestContext
}

describe('createBuilderMemory', () => {
  test('has no storage of its own, so the Mastra instance of the host provides it', () => {
    assert.equal(createBuilderMemory(memoryModels(noModels)).hasOwnStorage, false)
  })

  test('persists threads in a storage set after construction', async () => {
    const memory = createBuilderMemory(memoryModels(noModels))
    const storage = new InMemoryStore()
    memory.setStorage(storage)

    const thread = await memory.createThread({ resourceId: 'r' })

    const stored = await (await storage.getStore('memory'))?.getThreadById({ threadId: thread.id })
    assert.equal(stored?.id, thread.id)
  })
})

describe('memoryModels', () => {
  test('gives each role the model the host chose for the owner, through the same resolve', async () => {
    const asked: unknown[] = []
    const resolved: { modelId: string; resourceId: string }[] = []
    const { observer, reflector } = memoryModels({
      memoryFor: (owner) => {
        asked.push(owner)
        return {
          observer: `observer-of-${owner.resourceId}`,
          reflector: `reflector-of-${owner.resourceId}`,
        }
      },
      resolve: (modelId, { resourceId }) => {
        resolved.push({ modelId, resourceId })
        return `resolved:${modelId}`
      },
    })
    const requestContext = inACall('company:c1:person:p1')

    assert.equal(await ask(observer, requestContext), 'resolved:observer-of-company:c1:person:p1')
    assert.equal(await ask(reflector, requestContext), 'resolved:reflector-of-company:c1:person:p1')
    assert.deepEqual(asked, [
      { resourceId: 'company:c1:person:p1' },
      { resourceId: 'company:c1:person:p1' },
    ])
    assert.deepEqual(
      resolved.map((entry) => entry.modelId),
      ['observer-of-company:c1:person:p1', 'reflector-of-company:c1:person:p1'],
    )
  })

  test('hands a list of models to the observer and the reflector as the host built it', async () => {
    const accounts: ModelWithRetries[] = [
      { id: 'account-1', model: 'host/model' },
      { id: 'account-2', model: 'host/model' },
    ]
    const { observer, reflector } = memoryModels({ ...noModels, resolve: () => accounts })
    const requestContext = inACall('company:c1:person:p1')

    assert.equal(await ask(observer, requestContext), accounts)
    assert.equal(await ask(reflector, requestContext), accounts)
  })

  test('fails when the call has no owner, instead of picking a model for someone', async () => {
    const { observer } = memoryModels(noModels)

    await assert.rejects(ask(observer, new RequestContext()), /No resourceId/)
  })
})

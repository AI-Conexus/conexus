import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { RequestContext } from '@mastra/core/request-context'
import { AppSandboxes, appIdFrom } from './sandboxes.ts'
import { createLocalMachines, stoppable } from './testing/local-machines.ts'
import type { LocalMachines } from './testing/local-machines.ts'
import { HARNESS_APP_ID_KEY } from './types.ts'

let machines: LocalMachines

before(async () => {
  machines = await createLocalMachines()
})

after(async () => {
  await machines.dispose()
})

function localFactory() {
  machines.created.length = 0
  return { factory: machines.factory, created: machines.created }
}

describe('AppSandboxes', () => {
  test('calls the factory once and returns the same machine for the same app', () => {
    const { factory, created } = localFactory()
    const sandboxes = new AppSandboxes(factory)

    const first = sandboxes.forApp('a')
    const second = sandboxes.forApp('a')

    assert.equal(second, first)
    assert.deepEqual(created, ['a'])
  })

  test('calls the factory once per app', () => {
    const { factory, created } = localFactory()
    const sandboxes = new AppSandboxes(factory)

    const a = sandboxes.forApp('a')
    const b = sandboxes.forApp('b')

    assert.notEqual(b, a)
    assert.deepEqual(created, ['a', 'b'])
  })

  test('does not share machines between instances', () => {
    const { factory, created } = localFactory()
    const one = new AppSandboxes(factory)
    const other = new AppSandboxes(factory)

    assert.notEqual(one.forApp('a'), other.forApp('a'))
    assert.deepEqual(created, ['a', 'a'])
  })

  test('stops every created machine, can run twice, and recreates machines afterwards', async (t) => {
    const { factory, created } = localFactory()
    const sandboxes = new AppSandboxes(factory)
    const a = sandboxes.forApp('a')
    const b = sandboxes.forApp('b')
    const stopA = t.mock.method(stoppable(a.sandbox), 'stop')
    const stopB = t.mock.method(stoppable(b.sandbox), 'stop')

    await sandboxes.stopAll()
    await assert.doesNotReject(sandboxes.stopAll())

    assert.equal(stopA.mock.callCount(), 1)
    assert.equal(stopB.mock.callCount(), 1)
    assert.notEqual(sandboxes.forApp('a'), a)
    assert.deepEqual(created, ['a', 'b', 'a'])
  })

  test('stops the remaining machines and reports the failure when one stop rejects', async (t) => {
    const { factory } = localFactory()
    const sandboxes = new AppSandboxes(factory)
    const a = sandboxes.forApp('a')
    const b = sandboxes.forApp('b')
    t.mock.method(stoppable(a.sandbox), 'stop', async () => {
      throw new Error('boom')
    })
    const stopB = t.mock.method(stoppable(b.sandbox), 'stop')

    await assert.rejects(sandboxes.stopAll(), AggregateError)
    assert.equal(stopB.mock.callCount(), 1)
  })
})

describe('appIdFrom', () => {
  test('reads the app id from the request context', () => {
    const requestContext = new RequestContext()
    requestContext.set(HARNESS_APP_ID_KEY, 'app-1')

    assert.equal(appIdFrom(requestContext), 'app-1')
  })

  test('throws on an empty request context', () => {
    assert.throws(() => appIdFrom(new RequestContext()), /app id/)
  })

  test('throws when the app id is not a non-empty string', () => {
    const requestContext = new RequestContext()
    requestContext.set(HARNESS_APP_ID_KEY, 42)
    assert.throws(() => appIdFrom(requestContext), /app id/)

    requestContext.set(HARNESS_APP_ID_KEY, '')
    assert.throws(() => appIdFrom(requestContext), /app id/)
  })
})

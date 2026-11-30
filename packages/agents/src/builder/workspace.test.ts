import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { RequestContext } from '@mastra/core/request-context'
import { AppSandboxes } from './sandboxes.ts'
import type { LocalMachines } from './testing/local-machines.ts'
import { createLocalMachines } from './testing/local-machines.ts'
import { HARNESS_APP_ID_KEY } from './types.ts'
import { createBuilderWorkspace } from './workspace.ts'

let machines: LocalMachines

before(async () => {
  machines = await createLocalMachines()
})

after(async () => {
  await machines.dispose()
})

function contextFor(appId: string): RequestContext {
  const requestContext = new RequestContext()
  requestContext.set(HARNESS_APP_ID_KEY, appId)
  return requestContext
}

describe('createBuilderWorkspace', () => {
  test('resolves the same sandbox for the same app and another for a different app', async () => {
    const workspace = createBuilderWorkspace(new AppSandboxes(machines.factory))

    const first = await workspace.resolveSandbox({ requestContext: contextFor('a') })
    const again = await workspace.resolveSandbox({ requestContext: contextFor('a') })
    const other = await workspace.resolveSandbox({ requestContext: contextFor('b') })

    assert.notEqual(first, undefined)
    assert.equal(again, first)
    assert.notEqual(other, first)
  })

  test('resolves the filesystem of the app machine', async () => {
    const sandboxes = new AppSandboxes(machines.factory)
    const workspace = createBuilderWorkspace(sandboxes)

    const filesystem = await workspace.resolveFilesystem({ requestContext: contextFor('fs-app') })

    assert.equal(filesystem, sandboxes.forApp('fs-app').filesystem)
  })

  test('fails a request without an app instead of sharing a machine', async () => {
    const workspace = createBuilderWorkspace(new AppSandboxes(machines.factory))

    await assert.rejects(
      workspace.resolveSandbox({ requestContext: new RequestContext() }),
      /app id/,
    )
  })
})

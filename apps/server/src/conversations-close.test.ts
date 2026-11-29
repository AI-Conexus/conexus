import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { RequestContext } from '@mastra/core/request-context'
import { createMockModel } from '@mastra/core/test-utils/llm-mock'
import type { WorkspaceFilesystem } from '@mastra/core/workspace'
import { LocalFilesystem, LocalSandbox } from '@mastra/core/workspace'
import { conversationsOf } from './conversations-of.ts'
import { createIdentity } from './hub/identity/public.ts'
import { TEST_KIT } from './hub/identity/test-hub.ts'
import { subjectsOf } from './main.ts'
import { BUILDER_ID, HARNESS_APP_ID_KEY } from './mastra/index.ts'
import { testAppPorts } from './platform/test-app-ports.ts'
import type { TestDatabase } from './platform/test-database.ts'
import { createTestDatabase, silent, testConfig } from './platform/test-database.ts'
import { testMail } from './platform/test-mail.ts'

// The workspace reads skills at absolute paths; a local filesystem refuses them, as the Builder's own
// tests do (`builder/testing/local-machines.ts`), so the double takes them relative to its root.
function rootedAt(basePath: string): WorkspaceFilesystem {
  const filesystem = new LocalFilesystem({ id: `fs-${basePath}`, basePath })
  return new Proxy(filesystem, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target)
      if (typeof value !== 'function') return value
      return (first: unknown, ...rest: unknown[]) =>
        value.call(
          target,
          typeof first === 'string' && first.startsWith('/') ? first.slice(1) : first,
          ...rest,
        )
    },
  })
}

let shared: TestDatabase
let root = ''
const cleanups: (() => Promise<void> | void)[] = []
before(async () => {
  shared = await createTestDatabase({ after: (cleanup) => cleanups.push(cleanup) })
  root = await mkdtemp(join(tmpdir(), 'hub-close-'))
})
after(async () => {
  for (const cleanup of cleanups) await cleanup()
  await rm(root, { recursive: true, force: true })
})

test('fechar o Hub pausa as máquinas que as conversas do Construtor abriram', async (t) => {
  const config = testConfig(shared.runtimeUrl)
  const identity = createIdentity({
    kit: TEST_KIT,
    database: shared.database,
    config,
    log: silent,
    sendMail: testMail(config),
  })
  const { lakeRuns } = subjectsOf({
    mastraPool: shared.mastraPool,
    database: shared.database,
    config,
    identity,
    sendMail: testMail(config),
    ...testAppPorts(config),
    log: silent,
  })
  const stopped: string[] = []
  const model = createMockModel({ mockText: 'ok', version: 'v2' })
  Object.defineProperty(model, 'provider', { value: 'anthropic' })
  const { conversations } = conversationsOf({
    mastraPool: shared.mastraPool,
    automationClock: undefined,
    lakeRuns: () => lakeRuns,
    log: silent,
    builder: {
      machine: ({ appId }) => {
        const sandbox = new LocalSandbox({ id: appId, workingDirectory: join(root, appId) })
        t.mock.method(sandbox, 'stop', async () => {
          stopped.push(appId)
        })
        return { sandbox, filesystem: rootedAt(join(root, appId)) }
      },
      models: {
        defaultFor: () => 'host/default',
        resolve: () => model,
        memoryFor: () => ({ observer: 'host/default', reflector: 'host/default' }),
      },
    },
  })
  await conversations.prepare()
  const controller = conversations.mastra.getAgentController(BUILDER_ID)
  assert.ok(controller)
  const requestContext = new RequestContext()
  requestContext.set(HARNESS_APP_ID_KEY, 'close-app')
  const session = await controller.createSession({ requestContext })
  await session.sendMessage({ content: 'hello', requestContext })
  assert.deepEqual(stopped, [])

  await conversations.close()

  assert.deepEqual(stopped, ['close-app'])
})

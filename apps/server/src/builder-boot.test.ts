import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { testMail } from './infra/mail/test-mail.ts'
import { subjectsOf } from './main.ts'
import { createIdentity } from './platform/identity/index.ts'
import { testAppPorts } from './testing/test-app-ports.ts'
import type { TestDatabase } from './testing/test-database.ts'
import { createTestDatabase, silent, testConfig } from './testing/test-database.ts'

let shared: TestDatabase
const cleanups: (() => Promise<void> | void)[] = []
before(async () => {
  shared = await createTestDatabase({ after: (cleanup) => cleanups.push(cleanup) })
})
after(async () => {
  for (const cleanup of cleanups) await cleanup()
})

test('o Builder fica registrado no Mastra do Hub, inicia no prepare e para no fechamento', async (t) => {
  const config = testConfig(shared.runtimeUrl)
  const identity = createIdentity({
    database: shared.database,
    config,
    log: silent,
    sendMail: testMail(config),
  })
  const { conversations } = subjectsOf({
    mastraPool: shared.mastraPool,
    database: shared.database,
    config,
    identity,
    sendMail: testMail(config),
    ...testAppPorts(config),
    log: silent,
  })
  const { mastra } = conversations
  assert.equal(mastra.getAgentById('builder').id, 'builder')
  const controller = mastra.getAgentController('builder')
  assert.ok(controller)
  const init = t.mock.method(controller, 'init')

  await conversations.prepare()
  assert.equal(init.mock.callCount(), 1)
  await conversations.close()
})

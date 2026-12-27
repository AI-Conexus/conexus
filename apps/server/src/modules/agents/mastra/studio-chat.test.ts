// biome-ignore-all lint/nursery/noUnsafeTypeAssertion: the auth is a double of what the Mastra provider reads (`api.getSession`); its library type is far wider
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, mock, test } from 'node:test'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import { createMockModel } from '@mastra/core/test-utils/llm-mock'
import type { WorkspaceFilesystem } from '@mastra/core/workspace'
import { LocalFilesystem, LocalSandbox } from '@mastra/core/workspace'
import Fastify from 'fastify'
import { BUILDER_ID, createBuilder, HARNESS_APP_ID_KEY, mountStudio } from './index.ts'

// Mastra's login warns once, with `console.warn`, about its enterprise license in development (see studio.test.ts).
const warned = mock.method(console, 'warn', () => undefined)

let root = ''
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-chat-'))
})
after(async () => {
  warned.mock.restore()
  await rm(root, { recursive: true, force: true })
})

// The workspace reads skills at absolute paths; a local filesystem refuses them, so the double takes
// them relative to its root, as the Builder's own tests do.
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

async function studioWithBuilder(t: { after: (fn: () => Promise<void>) => void }) {
  const model = createMockModel({ mockText: 'ola', version: 'v2' })
  Object.defineProperty(model, 'provider', { value: 'anthropic' })
  const builder = createBuilder({
    sendTestApp: async () => 'https://x-teste.example.test/',
    testAppLabelOf: async () => undefined,
    machine: ({ appId }) => ({
      sandbox: new LocalSandbox({ id: appId, workingDirectory: join(root, appId) }),
      filesystem: rootedAt(join(root, appId)),
    }),
    models: {
      defaultFor: () => 'host/default',
      resolve: () => model,
      memoryFor: () => ({ observer: 'host/default', reflector: 'host/default' }),
    },
  })
  const mastra = new Mastra({
    agents: { [BUILDER_ID]: builder.agent },
    agentControllers: { [BUILDER_ID]: builder.controller },
    storage: new InMemoryStore(),
    logger: false,
  })
  const app = Fastify()
  t.after(async () => {
    await app.close()
    await builder.stop()
  })
  const auth = {
    api: {
      getSession: async () => ({
        user: { id: 'person-ana', email: 'ana@example.test' },
        session: { id: 's' },
      }),
    },
    $context: Promise.resolve({}),
  }
  await mountStudio(app, { mastra, auth: auth as never, company: 'dev' })
  await app.ready()
  return { app, mastra }
}

const PRESET = {
  [HARNESS_APP_ID_KEY]: 'app-1',
  controller: { session: { modelId: 'host/default' } },
}

function stream(
  app: Awaited<ReturnType<typeof studioWithBuilder>>['app'],
  requestContext?: object,
) {
  return app.inject({
    method: 'POST',
    url: '/api/agents/builder/stream',
    headers: { 'content-type': 'application/json', cookie: 'session=1' },
    payload: JSON.stringify({
      messages: [{ role: 'user', content: 'oi' }],
      memory: { resource: 'company:OTHER:person:forged', thread: 'thread-1' },
      requestContext,
    }),
  })
}

test('estúdio: uma mensagem ao Builder transmite por SSE e a thread fica com a pessoa da sessão, seja qual for o resource do corpo', async (t) => {
  const { app, mastra } = await studioWithBuilder(t)

  const response = await stream(app, PRESET)

  assert.equal(response.statusCode, 200, response.body)
  assert.match(String(response.headers['content-type']), /text\/event-stream/)
  assert.match(response.body, /ola/)
  const memory = await mastra.getStorage()?.getStore('memory')
  const thread = await memory?.getThreadById({ threadId: 'thread-1' })
  assert.equal(thread?.resourceId, 'company:dev:person:person-ana')
})

test('estúdio: o corpo do preset (appId e controller.session.modelId) resolve o modelo; sem a chave controller, a conversa não tem modelo', async (t) => {
  const { app } = await studioWithBuilder(t)

  const without = await stream(app, { [HARNESS_APP_ID_KEY]: 'app-1' })

  assert.match(without.body, /This conversation has no model/)
})

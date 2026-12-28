import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import { createMockModel } from '@mastra/core/test-utils/llm-mock'
import { TEST_ORIGIN } from '../../../testing/test-database.ts'
import { apiServer } from '../../../testing/test-lab.ts'
import type { MastraRouteKey } from './index.ts'
import { mountMastra } from './index.ts'

const PREFIX = '/api/probe'
const STREAM = `${PREFIX}/agents/probe/stream`
const GENERATE = `${PREFIX}/agents/probe/generate`
const HEADERS = { origin: TEST_ORIGIN, 'content-type': 'application/json' }
const BODY = { messages: 'oi' }

async function served(t: TestContext) {
  const seen: Record<string, unknown>[] = []
  const model = createMockModel({ mockText: 'ola', version: 'v2' })
  const probe = new Agent({
    id: 'probe',
    name: 'probe',
    model,
    instructions: ({ requestContext }) => {
      seen.push(Object.fromEntries(requestContext.entries()))
      return 'answer'
    },
  })
  const mastra = new Mastra({ agents: { probe }, storage: new InMemoryStore(), logger: false })
  const app = await apiServer(t, (api) =>
    mountMastra(api, {
      mastra,
      prefix: PREFIX,
      open: ['POST /agents/:agentId/generate', 'POST /agents/:agentId/stream'],
      guard: async () => ({ admitted: 'by the guard' }),
    }),
  )
  return { app, seen }
}

test('a key Mastra does not declare fails the boot, naming it', async (t) => {
  const mastra = new Mastra({ logger: false })
  const unknown: MastraRouteKey = 'GET /datasets/:datasetId/nothing'
  await assert.rejects(
    apiServer(t, (api) =>
      mountMastra(api, { mastra, prefix: PREFIX, open: [unknown], guard: async () => ({}) }),
    ),
    /GET \/datasets\/:datasetId\/nothing/,
  )
})

test('the run sees only what the guard returned, whatever the client sends', async (t) => {
  const { app, seen } = await served(t)
  const forged = { admitted: 'forged', role: 'forged' }
  const response = await app.inject({
    method: 'POST',
    url: `${GENERATE}?requestContext=${encodeURIComponent(JSON.stringify(forged))}`,
    headers: HEADERS,
    payload: JSON.stringify({ ...BODY, requestContext: forged }),
  })
  assert.equal(response.statusCode, 200, response.body)
  assert.ok(seen.length > 0)
  // `mastra__versions` is the default Mastra adds to every run, not something the client sent.
  for (const { mastra__versions: _, ...context } of seen) {
    assert.deepEqual(context, { admitted: 'by the guard' })
  }
})

test('a write from another site, a multipart body and a text body are refused', async (t) => {
  const { app, seen } = await served(t)
  async function refused(headers: Record<string, string>) {
    const response = await app.inject({
      method: 'POST',
      url: GENERATE,
      headers,
      payload: JSON.stringify(BODY),
    })
    return [response.statusCode, Object(response.json()).code]
  }
  assert.deepEqual(await refused({ ...HEADERS, origin: 'https://other.example.test' }), [
    403,
    'REQUEST_ORIGIN_REFUSED',
  ])
  assert.deepEqual(
    await refused({ ...HEADERS, 'content-type': 'multipart/form-data; boundary=x' }),
    [415, 'REQUEST_MEDIA_TYPE_REFUSED'],
  )
  assert.deepEqual(await refused({ ...HEADERS, 'content-type': 'text/plain' }), [
    415,
    'REQUEST_MEDIA_TYPE_REFUSED',
  ])
  assert.deepEqual(seen, [])
})

test("a streamed answer arrives with the server's security headers", async (t) => {
  const { app } = await served(t)
  const response = await app.inject({
    method: 'POST',
    url: STREAM,
    headers: HEADERS,
    payload: JSON.stringify(BODY),
  })
  assert.equal(response.statusCode, 200, response.body)
  assert.match(response.body, /ola/)
  assert.match(String(response.headers['content-security-policy']), /frame-ancestors 'none'/)
  assert.equal(response.headers['x-frame-options'], 'DENY')
  assert.equal(response.headers['referrer-policy'], 'no-referrer')
})

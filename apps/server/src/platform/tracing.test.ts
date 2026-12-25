import assert from 'node:assert/strict'
import type { IncomingHttpHeaders } from 'node:http'
import { createServer as createHttpServer } from 'node:http'
import { tmpdir } from 'node:os'
import { after, test } from 'node:test'
import { defineOperation, Person } from '@conexus/hub-api'
import type { ReadableSpan } from '@opentelemetry/sdk-trace'
import { z } from 'zod'
import { startTracing } from './tracing-sdk.ts'

const exported: ReadableSpan[] = []
const tracing = startTracing({
  exporter: {
    export: (spans, done) => {
      exported.push(...spans)
      done({ code: 0 })
    },
    shutdown: async () => undefined,
  },
})

// Loaded after recording starts, as `--import` loads them in the program.
const { createServer, answer, serve } = await import('./http.ts')
const { createTestDatabase, testConfig } = await import('./test-database.ts')
const { Failure } = await import('./failure.ts')
const trace = await import('./trace.ts')

const Listening = z.object({ port: z.number() })
const PERSON = Person.parse({ id: 'person-1', name: 'Ana Lima', email: 'ana@example.test' })
const FOREIGN_TRACE = '4bf92f3577b34da6a3ce929d0e0e4736'
const PLANTED = {
  urlToken: 'planted-url-token-71',
  sqlValue: 'planted-sql-value-72',
  cellValue: 'planted-cell-value-73',
  secret: 'planted-secret-74',
}

const probe = defineOperation({
  id: 'probeTrace',
  summary: 'Reads, calls out and fails inside, as a route does.',
  method: 'GET',
  path: '/api/probe/current',
  bodyLimit: 1024,
  success: { status: 200, body: z.object({ traceId: z.string() }) },
  failures: [],
})
const broken = defineOperation({
  id: 'brokenProbe',
  summary: 'Fails.',
  method: 'GET',
  path: '/api/probe/broken',
  bodyLimit: 1024,
  success: { status: 200, body: z.object({}) },
  failures: [],
})

test('um pedido vira uma árvore com o banco e a chamada para fora, e nada do que foi plantado sai', async (t) => {
  const database = await createTestDatabase(t)
  const outsideHeaders: IncomingHttpHeaders[] = []
  const outside = createHttpServer((request, response) => {
    outsideHeaders.push(request.headers)
    response.end('{}')
  })
  await new Promise<void>((done) => outside.listen(0, '127.0.0.1', done))
  const outsideOrigin = `http://127.0.0.1:${Listening.parse(outside.address()).port}`

  const app = await createServer(testConfig(database.runtimeUrl), {
    webRoot: tmpdir(),
    readSession: async () => ({
      kind: 'SIGNED_IN',
      person: PERSON,
      sessionToken: 'token',
      setCookie: [],
    }),
  })
  serve(app, probe, async ({ traceId }) => {
    await database.asOwner(`select '${PLANTED.sqlValue}' as cell`)
    await fetch(`${outsideOrigin}/rows?token=${PLANTED.urlToken}`, {
      headers: { authorization: `Bearer ${PLANTED.secret}` },
    })
    await trace
      .inSpan('work', { 'conexus.aws.operation': 'RunTask' }, async () => {
        throw new Error(`invalid value '${PLANTED.cellValue}'`)
      })
      .catch(() => undefined)
    return answer({ traceId })
  })
  serve(app, broken, () => {
    throw new Failure('NOT_FOUND')
  })
  const origin = await app.listen({ host: '127.0.0.1', port: 0 })
  after(async () => {
    await app.close()
    outside.close()
  })

  const response = await fetch(`${origin}/api/probe/current?token=${PLANTED.urlToken}`, {
    headers: {
      traceparent: `00-${FOREIGN_TRACE}-00f067aa0ba902b7-01`,
      authorization: `Bearer ${PLANTED.secret}`,
    },
  })
  const { traceId } = z.object({ traceId: z.string() }).parse(await response.json())
  const failed = await fetch(`${origin}/api/probe/broken`)
  const problem = z.object({ traceId: z.string() }).parse(await failed.json())
  await tracing.flush()

  assert.match(traceId, /^[0-9a-f]{32}$/)
  assert.notEqual(traceId, FOREIGN_TRACE, 'an id from outside is ignored')
  assert.equal(outsideHeaders[0]?.traceparent, undefined, 'ours is not sent out')

  function of(id: string) {
    return exported.filter((span) => span.spanContext().traceId === id)
  }
  const names = of(traceId)
    .map((span) => span.name)
    .sort()
  assert.deepEqual(names, ['GET', 'GET /api/probe/current', 'db SELECT', 'work'])
  assert.ok(
    of(problem.traceId).some((span) => span.name === 'GET /api/probe/broken'),
    'the id on the error screen is the trace of the request',
  )

  const sent = JSON.stringify(
    exported.map(({ name, attributes, events, links, status }) => ({
      name,
      attributes,
      events,
      links,
      status,
    })),
  )
  for (const value of [...Object.values(PLANTED), new URL(database.runtimeUrl.reveal()).pathname])
    assert.ok(!sent.includes(value.replace('/', '')), `${value} left the Hub`)
})

test('uma linha escrita dentro de um rastro leva o id dele, uma vez só', () =>
  trace.inTrace(null, 'work', async () => {
    const traceId = trace.currentTraceId()
    assert.deepEqual(trace.traceFields({}, 30, { bindings: () => ({}) }), { traceId })
    assert.deepEqual(trace.traceFields({}, 30, { bindings: () => ({ traceId }) }), {})
  }))

test('o trabalho de fundo começa fora do pedido, e o que foi guardado volta ao mesmo rastro', () =>
  trace.inTrace(null, 'request', async () => {
    const [traceId, kept] = [trace.currentTraceId(), trace.currentTraceParent()]
    assert.equal(
      trace.outsideRequest(() => trace.currentTraceId()),
      undefined,
    )
    await trace.outsideRequest(() =>
      trace.inTrace(kept, 'later', async () => assert.equal(trace.currentTraceId(), traceId)),
    )
    await trace.outsideRequest(() =>
      trace.inTrace(null, 'clock', async () => assert.notEqual(trace.currentTraceId(), traceId)),
    )
  }))

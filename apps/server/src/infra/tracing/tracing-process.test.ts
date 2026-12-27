import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { createTestDatabase, serveEnvironment } from '../../testing/test-database.ts'
import { spawnHub } from '../../testing/test-hub-process.ts'
import { until } from '../../testing/test-until.ts'

const REGISTER = join(import.meta.dirname, '..', '..', 'tracing-register.ts')

/** The program as the image starts it: recording loaded by `--import`, the store named by the standard. */
function recording(env: Record<string, string>, endpoint: string) {
  return {
    ...env,
    NODE_OPTIONS: `--import=${REGISTER}`,
    OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: endpoint,
  }
}

// slow: each test boots the real program, with its migrations, to see what `--import` records.
test('o programa entrega ao guarda o pedido e o banco, sem o endereço pedido', async (t) => {
  const database = await createTestDatabase(t)
  const received: string[] = []
  const store = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => {
      body += chunk
    })
    request.on('end', () => {
      received.push(body)
      response.end('{}')
    })
  })
  await new Promise<void>((done) => store.listen(0, '127.0.0.1', done))
  t.after(() => store.close())
  const endpoint = `http://127.0.0.1:${z.object({ port: z.number() }).parse(store.address()).port}/v1/traces`

  const hub = await spawnHub(t, recording(serveEnvironment(t, database.runtimeUrl), endpoint))
  const response = await fetch(`http://127.0.0.1:${hub.port}/api/status?token=planted-url-token-75`)
  assert.equal(response.status, 200)
  // The batch leaves on its timer, or with the shutdown that follows.
  await hub.stop()
  await until(() => received.some((body) => body.includes('/api/status')), 'the store got spans')

  const sent = received.join('')
  assert.match(sent, /"name":"GET \/api\/status"/)
  assert.match(sent, /"name":"db SELECT"/)
  assert.doesNotMatch(sent, /planted-url-token-75|select /i)
})

test('com o guarda parado, o Hub atende e desliga', async (t) => {
  const database = await createTestDatabase(t)
  // A port that was just freed: the connection is refused at once, on every machine.
  const gone = createServer()
  await new Promise<void>((done) => gone.listen(0, '127.0.0.1', done))
  const { port } = z.object({ port: z.number() }).parse(gone.address())
  await new Promise((done) => gone.close(done))
  const env = recording(
    serveEnvironment(t, database.runtimeUrl),
    `http://127.0.0.1:${port}/v1/traces`,
  )
  const hub = await spawnHub(t, env)
  const response = await fetch(`http://127.0.0.1:${hub.port}/api/status`)
  assert.equal(response.status, 200)
  await hub.stop()
  assert.ok(
    hub.lines.some((line) => line.msg === 'TRACES_NOT_SENT'),
    'the lost batch is in the log',
  )
})

// slow: the batch leaves on a 5 s timer, and the stop must find that send still in flight.
test('com um envio em andamento para um guarda que não responde, o Hub desliga logo', async (t) => {
  const database = await createTestDatabase(t)
  // An address nothing answers: where the network does not refuse it, the connection never opens.
  const env = recording(
    serveEnvironment(t, database.runtimeUrl),
    'http://10.255.255.1:4318/v1/traces',
  )
  const hub = await spawnHub(t, env)
  await fetch(`http://127.0.0.1:${hub.port}/api/status`)
  // Past the batch's timer: the send is under way and nothing is left queued behind it.
  await sleep(5_500)
  const began = Date.now()
  await hub.stop()
  assert.ok(Date.now() - began < 15_000, `the stop took ${Date.now() - began} ms`)
})

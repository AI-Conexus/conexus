import assert from 'node:assert/strict'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { createServer } from 'node:http'
import { text } from 'node:stream/consumers'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { FailureCode } from '@conexus/contracts'
import {
  approveTreatmentVersion,
  cancelInvitation,
  createInvitation,
  FAILURES,
  listCompanies,
} from '@conexus/contracts'
import { createHubClient, HubFailure } from './index.ts'

// The client against a real socket, through a transport the test hands it. A mock of `fetch` cannot
// express a reply that ends after the headers (testing T14).
const COMPANY_ID = '0f0e2c1a-1b1e-4c55-9a53-6a1f3c1d2e10'
const INVITATION_ID = '7c9a1f52-52d4-4b8e-9d1b-0f4a2c6e8b21'

type Served = { method: string; url: string; headers: IncomingMessage['headers']; body: string }

async function hubThatAnswers(t: TestContext, answer: (reply: ServerResponse) => void) {
  const served: Served[] = []
  const server: Server = createServer(async (request, reply) => {
    const { method = '', url = '', headers } = request
    served.push({ method, url, headers, body: await text(request) })
    answer(reply)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  assert.ok(address !== null && typeof address === 'object')
  const sent: RequestInit[] = []
  const hub = createHubClient({
    baseUrl: `http://127.0.0.1:${address.port}`,
    fetch: (input, init) => {
      sent.push(init ?? {})
      return fetch(input, init)
    },
  })
  return { hub, served, sent }
}

function json(status: number, body: unknown) {
  return (reply: ServerResponse) => {
    reply.writeHead(status, { 'content-type': 'application/json' })
    reply.end(JSON.stringify(body))
  }
}

function problem(code: FailureCode) {
  const { status, phrase } = FAILURES[code]
  return {
    type: `urn:conexus:problem:${code}`,
    title: phrase,
    status,
    code,
    traceId: '0'.repeat(32),
  }
}

function failureFrom(call: Promise<unknown>) {
  return call.then(
    () => assert.fail('the call did not fail'),
    (error: unknown) => {
      assert.ok(error instanceof HubFailure, `a HubFailure, got ${String(error)}`)
      return error
    },
  )
}

const NEW_INVITATION = {
  params: { companyId: COMPANY_ID },
  body: { email: 'davi@example.test', role: 'member' },
  attemptKey: '5d8f4a0e-93b1-4a3e-8f0e-1c2d3e4f5a6b',
} as const

test('a leitura vai pelo transporte injetado, ao endereço da operação, e volta lida pelo esquema', async (t) => {
  const page = { companies: [], mayOperate: false, next: { kind: 'END' } }
  const { hub, served, sent } = await hubThatAnswers(t, json(200, { ...page, extra: 'x' }))

  const listed = await hub.call(listCompanies, { query: { page: 'a b&c' } })

  assert.deepEqual(listed, page)
  assert.deepEqual(
    served.map(({ method, url, body }) => [method, url, body]),
    [['GET', '/api/companies?page=a+b%26c', '']],
  )
  assert.equal(served[0]?.headers['content-type'], undefined)
  assert.equal(served[0]?.headers['idempotency-key'], undefined)
  assert.equal(sent[0]?.credentials, 'same-origin')
})

test('um valor de consulta ausente não entra no endereço', async (t) => {
  const { hub, served } = await hubThatAnswers(t, json(500, {}))

  await failureFrom(hub.call(listCompanies, { query: { page: undefined } }))

  assert.equal(served[0]?.url, '/api/companies')
})

test('a escrita leva o corpo em JSON, a chave de tentativa e o parâmetro codificado', async (t) => {
  const { hub, served } = await hubThatAnswers(t, json(500, {}))

  await failureFrom(
    hub.call(createInvitation, { ...NEW_INVITATION, params: { companyId: 'a/b ?' } }),
  )

  const [request] = served
  assert.equal(request?.method, 'POST')
  assert.equal(request?.url, '/api/companies/a%2Fb%20%3F/invitations')
  assert.equal(request?.headers['content-type'], 'application/json')
  assert.equal(request?.headers['idempotency-key'], NEW_INVITATION.attemptKey)
  assert.deepEqual(JSON.parse(request?.body ?? ''), NEW_INVITATION.body)
})

test('um parâmetro numérico, como o número da versão de tratamento, vai no endereço', async (t) => {
  const { hub, served } = await hubThatAnswers(t, json(500, {}))

  await failureFrom(
    hub.call(approveTreatmentVersion, {
      params: { companyId: COMPANY_ID, modelId: INVITATION_ID, number: 3 },
      body: { hash: 'a'.repeat(64) },
    }),
  )

  assert.deepEqual(
    served.map(({ url }) => url),
    [`/api/companies/${COMPANY_ID}/data/treated/models/${INVITATION_ID}/versions/3/approve`],
  )
})

test('um sucesso sem corpo não lê resposta nenhuma', async (t) => {
  const { hub } = await hubThatAnswers(t, (reply) => {
    reply.writeHead(204)
    reply.end()
  })

  const result = await hub.call(cancelInvitation, {
    params: { companyId: COMPANY_ID, invitationId: INVITATION_ID },
    body: { revision: 1 },
  })

  assert.equal(result, undefined)
})

test('as credenciais do cliente vão em cada chamada', async () => {
  const seen: unknown[] = []
  const hub = createHubClient({
    baseUrl: 'http://hub.invalid',
    credentials: 'include',
    fetch: async (_input, init) => {
      seen.push(init?.credentials)
      return new Response('{}', { status: 500 })
    },
  })

  await failureFrom(hub.call(listCompanies, { query: {} }))

  assert.deepEqual(seen, ['include'])
})

test('um transporte que falha vira HubFailure sem desfecho conhecido, com a causa', async () => {
  const cause = new TypeError('offline')
  const hub = createHubClient({
    baseUrl: 'http://hub.invalid',
    fetch: () => {
      throw cause
    },
  })

  const error = await failureFrom(hub.call(listCompanies, { query: {} }))

  assert.equal(error.code, 'INTERNAL_UNEXPECTED')
  assert.equal(error.outcomeUnknown, true)
  assert.equal(error.cause, cause)
})

test('sem transporte injetado, o cliente usa o fetch global do momento da chamada', async (t) => {
  const hub = createHubClient({ baseUrl: 'http://hub.invalid' })
  const replaced = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('{}', { status: 500 }),
  )

  await failureFrom(hub.call(listCompanies, { query: {} }))

  assert.equal(replaced.mock.callCount(), 1)
})

test('um 200 fora do esquema da operação é falha, não dado', async (t) => {
  const { hub } = await hubThatAnswers(t, json(200, { companies: 'none' }))

  const error = await failureFrom(hub.call(listCompanies, { query: {} }))

  assert.equal(error.code, 'INTERNAL_UNEXPECTED')
  assert.equal(error.outcomeUnknown, true)
})

test('o sinal de quem chama encerra a chamada', async (t) => {
  const { hub } = await hubThatAnswers(t, () => undefined)
  const leaving = new AbortController()

  const call = hub.call(listCompanies, { query: {} }, { signal: leaving.signal, deadlineMs: null })
  setTimeout(() => leaving.abort(), 20)

  await failureFrom(call)
})

test('o prazo da chamada encerra a resposta que não vem', async (t) => {
  const { hub } = await hubThatAnswers(t, () => undefined)

  const error = await failureFrom(hub.call(listCompanies, { query: {} }, { deadlineMs: 50 }))

  assert.ok(error.cause instanceof Error)
  assert.equal(error.cause.name, 'TimeoutError')
})

function cutAfterHeaders(reply: ServerResponse) {
  reply.writeHead(201, { 'content-type': 'application/json', 'content-length': '200' })
  reply.write('{"company":{"id":"aaa')
  setTimeout(() => reply.socket?.destroy(), 20)
}

test('resposta que não decide: o corpo do 201 é cortado depois dos cabeçalhos', async (t) => {
  const { hub } = await hubThatAnswers(t, cutAfterHeaders)
  const error = await failureFrom(hub.call(createInvitation, NEW_INVITATION))
  assert.equal(error.outcomeUnknown, true)
  assert.ok(error.cause instanceof Error, 'the body-stream error is kept as the cause')
})

test('resposta que não decide: o corpo para além do prazo padrão', {
  timeout: 30_000,
}, async (t) => {
  const { hub } = await hubThatAnswers(t, (reply) => {
    reply.writeHead(201, { 'content-type': 'application/json', 'content-length': '200' })
    reply.write('{"company":{"id":"aaa')
  })
  const error = await failureFrom(hub.call(createInvitation, NEW_INVITATION))
  assert.equal(error.outcomeUnknown, true)
  assert.ok(error.cause instanceof Error)
})

test('resposta que não decide: a página 502 da borda', async (t) => {
  const { hub } = await hubThatAnswers(t, (reply) => {
    reply.writeHead(502, { 'content-type': 'text/html' })
    reply.end('<html>Bad gateway</html>')
  })
  const error = await failureFrom(hub.call(createInvitation, NEW_INVITATION))
  assert.equal(error.outcomeUnknown, true)
})

test('resposta que não decide: DATABASE_UNAVAILABLE do Hub, inteiro', async (t) => {
  const { hub } = await hubThatAnswers(t, json(503, problem('DATABASE_UNAVAILABLE')))
  const error = await failureFrom(hub.call(createInvitation, NEW_INVITATION))
  assert.equal(error.outcomeUnknown, true)
  assert.equal(error.code, 'DATABASE_UNAVAILABLE')
  assert.equal(error.supportCode, '0'.repeat(32), 'the code the person passes to support')
})

test('resposta que decide: MAIL_UNAVAILABLE do Hub, inteiro, com a mudança que ficou', async (t) => {
  const { hub } = await hubThatAnswers(t, json(502, problem('MAIL_UNAVAILABLE')))
  const error = await failureFrom(hub.call(createInvitation, NEW_INVITATION))
  assert.equal(error.outcomeUnknown, false)
  assert.equal(error.code, 'MAIL_UNAVAILABLE')
})

test('uma recusa da pessoa não traz código para o suporte', async (t) => {
  const { hub } = await hubThatAnswers(t, json(404, problem('NOT_FOUND')))
  const error = await failureFrom(hub.call(createInvitation, NEW_INVITATION))
  assert.equal(error.supportCode, undefined)
})

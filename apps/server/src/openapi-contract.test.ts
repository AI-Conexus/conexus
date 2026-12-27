import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Operation } from '@conexus/contracts'
import {
  answerConnectionLink,
  getConnection,
  getHealth,
  linkConnection,
  listCompanies,
  listConnections,
  registerClient,
  runLakeCopy,
  testConnection,
  unlinkConnection,
} from '@conexus/contracts'
import { z } from 'zod'
import { emitOpenApi, operations } from '../../../scripts/emit-openapi.ts'
import { hubOn } from './hub/identity/test-hub.ts'
import { TEST_ORIGIN, WRITE_HEADERS } from './platform/test-database.ts'

const Document = z.object({
  paths: z.record(
    z.string(),
    z.record(
      z.string(),
      z.object({
        responses: z.record(
          z.string(),
          z.object({ content: z.record(z.string(), z.unknown()).optional() }),
        ),
      }),
    ),
  ),
})

async function declared(operation: Operation, status: number): Promise<string[]> {
  const item = Document.parse(await emitOpenApi()).paths[operation.path]?.[
    operation.method.toLowerCase()
  ]
  return Object.keys(item?.responses[String(status)]?.content ?? {})
}

test('a resposta de sucesso sai com o status e o tipo que o documento declara', async (t) => {
  const { app } = await hubOn(t)
  const response = await app.inject({ method: 'GET', url: getHealth.path })
  assert.equal(response.statusCode, 200)
  assert.deepEqual(await declared(getHealth, response.statusCode), ['application/json'])
  assert.equal(String(response.headers['content-type']).split(';')[0], 'application/json')
})

test('a falha sai com o status e o tipo que o documento declara', async (t) => {
  const { app } = await hubOn(t)
  const response = await app.inject({
    method: 'GET',
    url: listCompanies.path,
    headers: { origin: TEST_ORIGIN, 'cf-connecting-ip': '203.0.113.7' },
  })
  assert.equal(response.statusCode, 401)
  assert.equal(response.json().code, 'SESSION_REQUIRED')
  assert.deepEqual(await declared(listCompanies, response.statusCode), ['application/problem+json'])
  assert.equal(String(response.headers['content-type']).split(';')[0], 'application/problem+json')
})

const PROBLEM = 'application/problem+json'

async function refusal(
  t: Parameters<typeof hubOn>[0],
  operation: Operation,
  request: { headers: Record<string, string>; payload?: string },
) {
  const { app } = await hubOn(t)
  const response = await app.inject({
    method: operation.method,
    url: operation.path,
    ...request,
  })
  assert.deepEqual(await declared(operation, response.statusCode), [PROBLEM])
  assert.equal(String(response.headers['content-type']).split(';')[0], PROBLEM)
  return response
}

test('a recusa de origem de uma escrita sai com o status e o tipo que o documento declara', async (t) => {
  const response = await refusal(t, registerClient, {
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.7' },
    payload: '{"name":"Acme"}',
  })
  assert.equal(response.statusCode, 403)
  assert.equal(response.json().code, 'REQUEST_ORIGIN_REFUSED')
})

test('o tipo de corpo recusado sai com o status e o tipo que o documento declara', async (t) => {
  const response = await refusal(t, answerConnectionLink, {
    headers: { ...WRITE_HEADERS, 'content-type': 'text/plain' },
    payload: 'ana@example.test',
  })
  assert.equal(response.statusCode, 415)
  assert.equal(response.json().code, 'REQUEST_MEDIA_TYPE_REFUSED')
})

test('o corpo acima do limite e o pedido malformado saem como o documento declara', async (t) => {
  const large = await refusal(t, answerConnectionLink, {
    headers: WRITE_HEADERS,
    payload: JSON.stringify({ fields: { name: 'x'.repeat(answerConnectionLink.bodyLimit) } }),
  })
  assert.equal(large.statusCode, 413)
  assert.equal(large.json().code, 'REQUEST_TOO_LARGE')
  const malformed = await refusal(t, answerConnectionLink, {
    headers: WRITE_HEADERS,
    payload: '{"fields":',
  })
  assert.equal(malformed.statusCode, 400)
  assert.equal(malformed.json().code, 'REQUEST_MALFORMED')
})

test('as rotas das ligações estão no documento, com o seu sucesso e as suas falhas', async () => {
  assert.deepEqual(await declared(listConnections, 200), ['application/json'])
  assert.deepEqual(await declared(linkConnection, 201), ['application/json'])
  assert.deepEqual(await declared(linkConnection, 409), [PROBLEM])
  assert.deepEqual(await declared(linkConnection, 422), [PROBLEM])
  assert.deepEqual(await declared(getConnection, 200), ['application/json'])
  assert.deepEqual(await declared(getConnection, 404), [PROBLEM])
  assert.deepEqual(await declared(testConnection, 200), ['application/json'])
  assert.deepEqual(await declared(testConnection, 500), [PROBLEM])
  assert.deepEqual(await declared(unlinkConnection, 404), [PROBLEM])
})

test('rodar a cópia agora declara 202 e 200, os dois com o corpo { already }', async () => {
  const item = Document.parse(await emitOpenApi()).paths[runLakeCopy.path]?.post
  assert.deepEqual(
    Object.keys(item?.responses ?? {}).filter((status) => status.startsWith('2')),
    ['200', '202'],
  )
  const schemas = ['200', '202'].map((status) => item?.responses[status]?.content)
  const answer = {
    'application/json': {
      schema: {
        type: 'object',
        properties: { already: { type: 'boolean' } },
        required: ['already'],
        additionalProperties: false,
      },
    },
  }
  assert.deepEqual(schemas, [answer, answer])
})

test('cada operação do contrato tem rota: na porta pública ou, se é do despachante, só na dele', async (t) => {
  const { app, edge } = await hubOn(t)
  const served = operations().map((operation) => {
    const { method } = operation
    const url = operation.path.replaceAll(/\{(\w+)\}/g, ':$1')
    return [operation.id, app.hasRoute({ method, url }), edge.hasRoute({ method, url })]
  })
  assert.deepEqual(
    served,
    operations().map(({ id, edge: ofEdge = false }) => [id, !ofEdge, ofEdge]),
  )
})

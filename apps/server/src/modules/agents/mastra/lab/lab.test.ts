import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { mastraCost } from '@conexus/evals'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { MastraLanguageModelV2Mock, simulateReadableStream } from '@mastra/core/test-utils/llm-mock'
import { PostgresStore } from '@mastra/pg'
import { memberOn, plantCompany } from '../../../../platform/identity/test-library.ts'
import { silent, TEST_ORIGIN } from '../../../../testing/test-database.ts'
import type { Hub, Person } from '../../../../testing/test-hub.ts'
import {
  ANA,
  BRUNO,
  CARLA,
  hubOn,
  hubWithLog,
  personOn,
  problem,
} from '../../../../testing/test-hub.ts'
import { unreachableMastraPool } from '../../../../testing/test-lab.ts'
import { createLabMastra } from '../index.ts'

const LAB = '/api/lab/mastra'

function get(hub: Hub, url: string, person?: Person) {
  return hub.app.inject({
    method: 'GET',
    url,
    headers: person ? { cookie: person.cookie } : {},
  })
}

async function read(hub: Hub, person: Person, path: string) {
  const response = await get(hub, `${LAB}${path}`, person)
  assert.equal(response.statusCode, 200, response.body)
  return Object(response.json())
}

async function seeded(t: TestContext) {
  const hub = await hubOn(t)
  const operator = await personOn(hub, ANA)
  await hub.lab.seed()
  const [set] = (await read(hub, operator, '/datasets')).datasets
  const listed = await read(hub, operator, `/datasets/${set.id}/items?perPage=50`)
  const items: { id: string; externalId: string }[] = listed.items
  return { hub, operator, set, items }
}

/** The routes the Lab opens, over a real set and item. */
function openRoutes(datasetId: string, itemId: string): string[] {
  return [
    '/datasets',
    `/datasets/${datasetId}`,
    `/datasets/${datasetId}/items`,
    `/datasets/${datasetId}/items/${itemId}`,
    '/experiments',
    `/datasets/${datasetId}/experiments/none/results`,
    '/observability/traces/none',
  ]
}

/** The Lab's own operations, with the body each takes. */
function operations(datasetId: string) {
  const draft = { instructions: 'Answer in one word.' }
  const id = '0b6c1a52-7c1f-4a7e-9a55-000000000001'
  return [
    ['POST', '/api/lab/estimates', { datasetId, draft }],
    ['POST', '/api/lab/comparisons', { datasetId, draft, maximumUsd: 15 }],
    ['GET', `/api/lab/comparisons/${id}`, undefined],
    ['PUT', `/api/lab/comparisons/${id}/decision`, { kind: 'follow', reason: 'Acertou mais.' }],
  ] as const
}

type Call = readonly [method: 'GET' | 'POST' | 'PUT', url: string, body: object | undefined]

function send(hub: Hub, [method, url, body]: Call, person?: Person) {
  return hub.app.inject({
    method,
    url,
    headers: {
      ...(person ? { cookie: person.cookie } : {}),
      origin: TEST_ORIGIN,
      ...(method === 'POST' ? { 'idempotency-key': randomUUID() } : {}),
    },
    ...(body === undefined ? {} : { payload: body }),
  })
}

test('the operator reads the set list, one set, its questions, a search and one question', async (t) => {
  const { hub, operator, set, items } = await seeded(t)
  assert.equal((await read(hub, operator, '/datasets')).datasets.length, 1)
  assert.equal((await read(hub, operator, `/datasets/${set.id}`)).name, set.name)
  assert.match(set.name, /^g1-pt-/)
  assert.equal(set.metadata.title['pt-BR'], 'Compras, vendas e estoque')
  assert.equal(items.length, 35)
  assert.equal(new Set(items.map((item) => item.externalId)).size, 35)

  const found = await read(
    hub,
    operator,
    `/datasets/${set.id}/items?search=${encodeURIComponent('Firm 0014')}&perPage=50`,
  )
  assert.equal(found.items.length, 3)

  const [wanted] = found.items
  const one = await read(hub, operator, `/datasets/${set.id}/items/${wanted.id}`)
  assert.equal(one.externalId, wanted.externalId)
  assert.deepEqual(one.groundTruth, wanted.groundTruth)
})

test('a set of 51 items answers 50 and the next page reads the last one', async (t) => {
  const { hub, operator } = await seeded(t)
  const lab = new Mastra({
    storage: new PostgresStore({
      id: 'test-lab',
      pool: hub.test.mastraPool,
      schemaName: 'mastra_lab',
    }),
    logger: false,
  })
  const dataset = await lab.datasets.create({ name: 'fifty-one' })
  await dataset.addItems({
    items: Array.from({ length: 51 }, (_, n) => ({ externalId: `item-${n}`, input: `q ${n}` })),
  })
  const first = await read(hub, operator, `/datasets/${dataset.id}/items?page=0&perPage=50`)
  const second = await read(hub, operator, `/datasets/${dataset.id}/items?page=1&perPage=50`)
  assert.deepEqual(
    [first.items.length, first.pagination.hasMore, second.items.length, second.pagination.hasMore],
    [50, true, 1, false],
  )
  const ids = [...first.items, ...second.items].map((item) => item.externalId)
  assert.equal(new Set(ids).size, 51)
})

test('nobody but the operator reads any open route', async (t) => {
  const { hub, set, items } = await seeded(t)
  const owner = await personOn(hub, { name: 'Davi Souza', email: 'davi@example.test' })
  await plantCompany(hub.test, owner.id)
  const carla = await personOn(hub, CARLA)
  const other = await plantCompany(hub.test, carla.id, 'Outra Empresa')
  const admin = await memberOn(hub, other, BRUNO, 'admin')

  for (const path of openRoutes(set.id, String(items[0]?.id))) {
    const nobody = await get(hub, `${LAB}${path}`)
    assert.deepEqual([nobody.statusCode, problem(nobody).code], [401, 'SESSION_REQUIRED'], path)
    for (const person of [owner, admin]) {
      const refused = await get(hub, `${LAB}${path}`, person)
      assert.deepEqual([refused.statusCode, problem(refused).code], [404, 'NOT_FOUND'], path)
    }
  }
})

test("an unknown id and a dataset of the server's own Mastra answer 404", async (t) => {
  const { hub, operator, set } = await seeded(t)
  const own = await hub.mastra.datasets.create({ name: 'of-the-hub' })
  for (const path of [
    '/datasets/nothing',
    '/datasets/nothing/items',
    `/datasets/${set.id}/items/nothing`,
    `/datasets/${own.id}`,
  ]) {
    assert.equal((await get(hub, `${LAB}${path}`, operator)).statusCode, 404, path)
  }
})

test("the questions are in the Lab's schema and the server's own Mastra holds none", async (t) => {
  const { hub } = await seeded(t)
  const { rows } = await hub.test.mastraPool.query(
    'select count(*)::int as items from mastra_lab.mastra_dataset_items',
  )
  assert.deepEqual(rows, [{ items: 35 }])
  assert.deepEqual((await hub.mastra.datasets.list()).datasets, [])
})

test('seeding twice at once and then again leaves one set of 35, its id its name', async (t) => {
  const hub = await hubOn(t)
  const operator = await personOn(hub, ANA)
  await Promise.all([hub.lab.seed(), hub.lab.seed()])
  await hub.lab.seed()
  const { datasets } = await read(hub, operator, '/datasets')
  assert.equal(datasets.length, 1)
  assert.equal(datasets[0].id, datasets[0].name)
  const listed = await read(hub, operator, `/datasets/${datasets[0].id}/items?perPage=100`)
  assert.equal(listed.pagination.total, 35)
})

test("the Lab's database out: the server answers, the seed is logged, a read is a Problem", async (t) => {
  const labPool = await unreachableMastraPool(t)
  const hub = await hubWithLog(t, undefined, { outside: () => ({ labPool }) })
  const operator = await personOn(hub, ANA)
  await hub.lab.seed()
  assert.ok(hub.errors.some((line) => line.message === 'LAB_SEED_FAILED'))
  const response = await get(hub, `${LAB}/datasets`, operator)
  assert.equal(response.statusCode, 500)
  assert.equal(problem(response).code, 'INTERNAL_UNEXPECTED')
  assert.equal(Object(response.json()).error, undefined)
  assert.equal((await get(hub, '/api/clients', operator)).statusCode, 200)
})

test('no Mastra route outside the four is served', async (t) => {
  const { hub, operator, set } = await seeded(t)
  for (const [method, url] of [
    ['GET', '/api/datasets'],
    ['GET', `${LAB}/observability/traces`],
    ['POST', `${LAB}/datasets/${set.id}/items`],
  ] as const) {
    const response = await hub.app.inject({
      method,
      url,
      headers: { cookie: operator.cookie, origin: TEST_ORIGIN },
    })
    assert.equal(response.statusCode, 404, `${method} ${url}`)
  }
})

test("after one turn the Lab's store answers its trace and a price", async (t) => {
  const hub = await hubOn(t)
  const mastra = createLabMastra(hub.test.mastraPool, silent)
  const usage = { inputTokens: 1000, outputTokens: 200, totalTokens: 1200 }
  const text = 'Seven.'
  const model = new MastraLanguageModelV2Mock({
    provider: 'anthropic',
    modelId: 'claude-sonnet-5-5',
    doGenerate: async () => ({
      finishReason: 'stop' as const,
      usage,
      warnings: [],
      content: [{ type: 'text' as const, text }],
    }),
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'stream-start' as const, warnings: [] },
          { type: 'text-start' as const, id: '1' },
          { type: 'text-delta' as const, id: '1', delta: text },
          { type: 'text-end' as const, id: '1' },
          { type: 'finish' as const, finishReason: 'stop' as const, usage },
        ],
      }),
    }),
  })
  const agent = new Agent({ id: 'traced', name: 'traced', instructions: 'Answer.', model })
  mastra.addAgent(agent)
  const result = await agent.generate('How many?')
  const traceId = String(result.traceId)

  const cost = await mastraCost(mastra)({ traceId, threadId: 'none' })
  assert.ok(typeof cost === 'number' && cost > 0, String(cost))
  const store = await mastra.getStorage()?.getStore('observability')
  const trace = await store?.getTrace({ traceId })
  assert.ok((trace?.spans.length ?? 0) > 0)
})

test("nobody but the operator calls the Lab's operations", async (t) => {
  const { hub, operator, set } = await seeded(t)
  const owner = await personOn(hub, { name: 'Davi Souza', email: 'davi@example.test' })
  await plantCompany(hub.test, owner.id)
  // A comparison that exists, so the read's 404 is the guard's and not the id's.
  const planted = '0b6c1a52-7c1f-4a7e-9a55-000000000001'
  const dataset = await createLabMastra(hub.test.mastraPool, silent).datasets.get({ id: set.id })
  await dataset.createExperiment({ id: `${planted}.current`, grouping: { comparisonId: planted } })
  for (const operation of operations(set.id)) {
    const nobody = await send(hub, operation)
    assert.deepEqual([nobody.statusCode, problem(nobody).code], [401, 'SESSION_REQUIRED'])
    const refused = await send(hub, operation, owner)
    assert.deepEqual([refused.statusCode, problem(refused).code], [404, 'NOT_FOUND'])
  }
  const [, , reading] = operations(set.id)
  const answered = await send(hub, reading, operator)
  assert.equal(answered.statusCode, 200, answered.body)
  assert.equal(Object(answered.json()).why, 'interrupted')
  const decided = await send(hub, operations(set.id)[3], operator)
  assert.deepEqual([decided.statusCode, problem(decided).code], [409, 'LAB_NOT_FINISHED'])
})

test('the operator decides a finished comparison once, with a reason, under their name', async (t) => {
  const { hub, operator, set } = await seeded(t)
  const id = '0b6c1a52-7c1f-4a7e-9a55-000000000001'
  const score = { correct: 1, answered: 1, notAttempted: 0, providerErrors: 0, harnessErrors: 0 }
  const report = {
    kind: 'valid',
    arms: ['current', 'draft'].map((arm) => ({ arm, ...score, costUsd: null })),
    pairs: [
      {
        ...{ arm: 'draft', baseline: 'current', pairs: 1, meanDiff: 0, se: 0, seClustered: 0 },
        ci95: { low: 0, high: 0 },
        mcnemar: { onlyArm: 0, onlyBaseline: 0, p: 1 },
        verdict: 'not_distinguished',
      },
    ],
    failures: [],
  }
  const draft = { instructions: 'Answer in one word.' }
  const models = { current: 'anthropic/claude-sonnet-5', draft: 'anthropic/claude-sonnet-5' }
  const dataset = await createLabMastra(hub.test.mastraPool, silent).datasets.get({ id: set.id })
  await dataset.createExperiment({
    id: `${id}.current`,
    grouping: { comparisonId: id },
    metadata: {
      lab: { fingerprint: 'f', draft, models, maximumUsd: 15 },
      outcome: { kind: 'report', report },
    },
  })
  const url = `/api/lab/comparisons/${id}/decision`
  const blank = await send(hub, ['PUT', url, { kind: 'follow', reason: '  ' }], operator)
  assert.deepEqual([blank.statusCode, problem(blank).code], [400, 'REQUEST_MALFORMED'])

  const decided = await send(hub, operations(set.id)[3], operator)
  assert.equal(decided.statusCode, 200, decided.body)
  const { at: _at, ...decision } = Object(decided.json()).decision
  assert.deepEqual(decision, { kind: 'follow', reason: 'Acertou mais.', by: ANA.name, draft })

  const again = await send(hub, ['PUT', url, { kind: 'discard', reason: 'Outra.' }], operator)
  assert.deepEqual([again.statusCode, problem(again).code], [409, 'LAB_ALREADY_DECIDED'])
})

test('with no company configured the operator is told so, and no input can name one', async (t) => {
  const { hub, operator, set } = await seeded(t)
  const [estimate, start] = operations(set.id)
  for (const operation of [estimate, start] as const) {
    const response = await send(hub, operation, operator)
    assert.deepEqual([response.statusCode, problem(response).code], [409, 'LAB_NOT_CONFIGURED'])
  }
  const [method, url, body] = estimate
  const named = await send(hub, [method, url, { ...body, companyId: 'x' }], operator)
  assert.deepEqual([named.statusCode, problem(named).code], [400, 'REQUEST_MALFORMED'])
})

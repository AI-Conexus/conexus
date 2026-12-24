import assert from 'node:assert/strict'
import test from 'node:test'
import { get, post } from '@conexus/connector-sdk'
import { z } from 'zod'
import type { Facts } from '../scripts/facts.ts'
import { NO_FACTS } from '../scripts/facts.ts'
import { withToolFacts } from '../scripts/source.ts'
import type { Table } from './check-fixture.ts'
import {
  copying,
  factsOf,
  lines,
  paged,
  ROUTE,
  reading,
  said,
  stating,
  TABLE,
  TODAY,
  tableSending,
  UNPAGED,
} from './check-fixture.ts'
import { meuSistema } from './meu-sistema/definition.ts'
import { ADDRESS, apiOf, openApi, query, REQUIRED, STATUS } from './openapi-fixture.ts'

test('a read and a table like their source leave only what no fact can compare', async () => {
  const all = await lines(copying(meuSistema), factsOf())
  assert.deepEqual(
    all.filter((line) => !line.startsWith('OK')),
    [
      "NOT CHECKED connector: the login's own requests: only its addresses are compared",
      'NOT CHECKED registros: the values of "cursor": only an input fills them',
      `NOT CHECKED registros: the answer is read by the connector's code: rows "items", total "total", errors 429`,
    ],
  )
})

test('with no facts a connector is not checked, never green', async () => {
  assert.deepEqual(await lines(meuSistema, undefined), ['NOT CHECKED connector: no facts.json'])
})

test('a route the source does not have, or a part of it left unfilled, is red', async () => {
  const other = reading({ request: () => get('/outros') })
  assert.deepEqual(await said(other, factsOf()), [
    'RED registros: GET /outros is not in facts.json',
  ])
  const unfilled = reading({ request: () => get('/registros/{id}') })
  assert.deepEqual(await said(unfilled, factsOf()), [
    'RED registros: a route with a part left unfilled: /registros/{id}',
  ])
})

test('a route only a filter reaches is compared too', async () => {
  const Filter = z.object({ limit: z.number().optional(), id: z.string().optional() })
  const connector = reading({
    input: Filter,
    ...UNPAGED,
    request: (input) => {
      const { id, limit } = Filter.parse(input)
      return id === undefined ? get('/registros', { limit }) : get('/registros/busca', { id })
    },
  })
  const found = await said(connector, factsOf())
  assert.ok(found.includes('RED registros: GET /registros/busca is not in facts.json'))
})

test('a parameter the source does not list is red, whichever input sends it', async () => {
  const Choice = z.object({
    por: z.union([z.object({ nome: z.string() }), z.object({ dono: z.string() })]).optional(),
  })
  // The probe sends neither, and only the second way of asking sends the owner.
  const connector = reading({
    input: Choice,
    ...UNPAGED,
    request: (input) => {
      const { por } = Choice.parse(input)
      return get('/registros', { limit: 5, dono: por && 'dono' in por ? por.dono : undefined })
    },
  })
  assert.ok(
    (await said(connector, factsOf())).includes(
      'RED registros: sends "dono", which the source does not list',
    ),
  )
})

test('one name in the query and in the body is two parameters', async () => {
  const body = { content: { 'application/json': { schema: { properties: { limit: {} } } } } }
  const facts = factsOf(apiOf([], undefined, { requestBody: body }))
  const route = 'POST /registros'
  const moved: Facts = { ...facts, routes: { [route]: facts.routes[ROUTE] ?? [] } }
  const connector = reading({
    ...UNPAGED,
    input: z.object({}),
    request: () => ({ ...post('/registros', { limit: 5 }), query: { limit: '5' } }),
  })
  assert.ok(
    (await said(connector, moved)).includes(
      'RED registros: sends "limit", which the source does not list',
    ),
  )
})

test('a required parameter not sent is red, in the read and in the table', async () => {
  assert.deepEqual(await said(meuSistema, factsOf(openApi([REQUIRED]))), [
    'RED registros: does not send the required "site"',
  ])
  const Input = z.object({
    limit: z.number().optional(),
    cursor: z.string().optional(),
    site: z.string().optional(),
  })
  // The probe names the site and the table's input does not.
  const connector = reading({
    input: Input,
    probe: () => ({ limit: 5, site: 'um' }),
    request: (input) => get('/registros', Input.parse(input)),
  })
  const found = await said(copying(connector), factsOf(openApi([REQUIRED])))
  assert.deepEqual(
    found.filter((line) => line.startsWith('RED')),
    ['RED table registros: does not send the required "site"'],
  )
})

test('a required body not sent is red', async () => {
  const required = { requestBody: { required: true, content: {} } }
  assert.deepEqual(
    await said(meuSistema, factsOf(apiOf([], undefined, required))).then((all) => all.slice(0, 3)),
    [
      'RED registros: sends "limit", which the source does not list',
      'RED registros: sends "cursor", which the source does not list',
      'RED registros: does not send the required body',
    ],
  )
})

test('a list the source pages, read with no paging, is red', async () => {
  assert.ok(
    (await said(reading(UNPAGED), factsOf())).includes(
      'RED registros: the source pages (limit, cursor) and the read declares no paging',
    ),
  )
})

test('a page larger than the source allows, or than its own input takes, is red', async () => {
  const Wide = z.object({ limit: z.number().optional(), cursor: z.string().optional() })
  const wide = reading({ input: Wide, ...paged(500) })
  assert.deepEqual(await said(wide, factsOf()), [
    'RED registros: sends "limit" 500, over the source\'s maximum 100',
  ])
  assert.deepEqual(await said(reading(paged(500)), factsOf()), [
    'RED registros: declares pages of 500, which its own input refuses',
  ])
})

test('a page size outside the list of sizes the source takes is red', async () => {
  const sizes = query('limit', { type: 'integer', enum: [10, 50] })
  const found = await said(meuSistema, factsOf(apiOf([sizes, query('cursor', {})])))
  assert.ok(found.includes('RED registros: sends "limit" 100, not one of 10, 50'))
})

test('an address the scope card did not allow is red', async () => {
  const facts = { ...factsOf(), origins: ['https://api.meu-sistema.invalid'] }
  assert.deepEqual(await said(meuSistema, facts), [
    'RED connector: https://login.meu-sistema.invalid is not an address facts.json allows',
  ])
})

const ASKED = 'ASK table registros: "status" is not sent and the source defaults it to "ON"'
const NEVER = 'NOT CHECKED registros: it never sends what the source defaults: status ("ON")'

test('every other API origin of the connector must be an allowed address too', async () => {
  const connector = { ...meuSistema, origins: { planilhas: 'https://planilhas.invalid' as const } }
  assert.ok(
    (await lines(connector, factsOf())).includes(
      'RED connector: https://planilhas.invalid is not an address facts.json allows',
    ),
  )
})

test('a default a table does not send is a question until facts.json answers it', async () => {
  const facts = factsOf(openApi([STATUS]))
  assert.deepEqual(await said(copying(meuSistema), facts), [NEVER, ASKED])
  function answered(answer: 'hides-no-row' | 'gate-2', byDefault = 'ON'): Facts {
    const one = { table: 'registros', parameter: 'status', default: byDefault, answer }
    return { ...facts, answers: [{ ...one, why: 'the page says so' }] }
  }
  const settled = await lines(copying(meuSistema), answered('hides-no-row'))
  assert.equal(settled.filter((line) => line.startsWith('ASK')).length, 0)
  assert.match(settled.join('\n'), /OK table registros: .*it hides no row, the page says so/)
  // Left for gate 2 it is no longer a question, and is not proved either.
  assert.deepEqual(await said(copying(meuSistema), answered('gate-2')), [
    NEVER,
    'NOT CHECKED table registros: "status" is not sent and the source defaults it to "ON": to measure at gate 2, the page says so',
  ])
  // An answer holds only for the default it answered.
  assert.ok((await said(copying(meuSistema), answered('hides-no-row', 'OFF'))).includes(ASKED))
})

test('a default is excused only for what the read pages by, whatever its name', async () => {
  // `start` is a date here, and the read pages by `cursor`.
  const start = query('start', { type: 'string', default: '-30d' })
  const size = query('limit', { type: 'integer', maximum: 100, default: 20 })
  const facts = factsOf(apiOf([size, query('cursor', { default: 'first' }), start]))
  const found = await said(copying(meuSistema), facts)
  assert.deepEqual(
    found.filter((line) => line.startsWith('ASK')),
    ['ASK table registros: "start" is not sent and the source defaults it to "-30d"'],
  )
  // Nor does an agent's word that it pages.
  const says = { about: 'parameter' as const, name: 'start', in: 'query' as const }
  const worded = stating(facts, [
    { says: { ...says, required: false, pages: true }, excerpt: 'start pages the list' },
  ])
  assert.equal(
    (await said(copying(meuSistema), worded)).filter((line) => line.startsWith('ASK')).length,
    1,
  )
})

test("a table's input goes through the read's own schema, as a copy sends it", async () => {
  const facts = factsOf(openApi([STATUS]))
  const Defaulted = z.object({
    limit: z.number().optional(),
    cursor: z.string().optional(),
    status: z.enum(['ON', 'OFF']).default('OFF'),
  })
  const defaulted = reading({
    input: Defaulted,
    request: (input) => get('/registros', Defaulted.parse(input)),
  })
  assert.ok(!(await said(copying(defaulted), facts)).some((line) => line.startsWith('ASK')))
  const stripping = reading({ request: (input) => get('/registros', Object(input)) })
  assert.ok(
    (await said(copying(stripping, tableSending({ status: 'OFF' })), facts)).includes(ASKED),
  )
  const refused = await said(copying(defaulted, tableSending({ status: 'ANY' })), facts)
  assert.match(refused.join('\n'), /^RED table registros: the read refuses the table's input: /m)
})

test('a table read by the query door, or whose read is gone, never reads as right', async () => {
  const door: Table = { ...TABLE, source: { kind: 'TABLE', table: 'T' } }
  assert.deepEqual(await said(copying(meuSistema, door), factsOf()), [
    'NOT CHECKED table registros: read by the query door, no facts',
  ])
  const gone: Table = { ...TABLE, source: { kind: 'OPERATION', operation: 'outra', input: {} } }
  assert.deepEqual(await said(copying(meuSistema, gone), factsOf()), [
    'RED table registros: no read outra',
  ])
})

test("an agent's correction of a paging mark stands through a new reading, and is shown", async () => {
  const stated = ['limit', 'cursor'].map((name) => ({
    says: {
      about: 'parameter' as const,
      name,
      in: 'query' as const,
      required: false,
      pages: false,
    },
    excerpt: `${name} narrows the rows`,
  }))
  const facts = withToolFacts(stating(factsOf(), stated), {
    api: openApi(),
    address: ADDRESS,
    date: TODAY,
    routes: [ROUTE],
  })
  assert.deepEqual(await said(reading(UNPAGED), facts), [
    'NOT CHECKED registros: the source answers a list and no paging parameter was recognised',
    `NOT CHECKED registros: whether "limit" pages is the agent's word: "limit narrows the rows"`,
    `NOT CHECKED registros: whether "cursor" pages is the agent's word: "cursor narrows the rows"`,
  ])
})

test("the read's own paging marks a parameter, whatever the source calls it", async () => {
  const connector = reading({
    request: (input) => {
      const { limit } = z.object({ limit: z.number().optional() }).parse(input)
      return get('/registros', { quantos: limit })
    },
  })
  const facts = factsOf(apiOf([query('quantos', { type: 'integer', maximum: 50 })]))
  assert.deepEqual(await said(connector, facts), [
    'RED registros: sends "quantos" 100, over the source\'s maximum 50',
    'NOT CHECKED registros: what the input "cursor" sends: no invented value of it changes the request',
  ])
})

test('no facts at all of a route is no route of the source', async () => {
  assert.deepEqual(await said(meuSistema, { ...factsOf(), routes: NO_FACTS.routes }), [
    'RED registros: GET /registros is not in facts.json',
  ])
})

test('a request that breaks, or a table that asks another route, is red', async () => {
  const Broken = z.object({ limit: z.number().optional(), todos: z.boolean().optional() })
  const connector = reading({
    ...UNPAGED,
    input: Broken,
    request: (input) => {
      if (Broken.parse(input).todos) throw new Error('not that way')
      return get('/registros', { limit: 5 })
    },
  })
  assert.deepEqual(await said(copying(connector, tableSending({ todos: true })), factsOf()), [
    'RED registros: cannot build its request: not that way',
    'RED table registros: cannot build its request: not that way',
  ])
  const other = reading({
    ...UNPAGED,
    input: Broken,
    request: (input) => get(Broken.parse(input).todos ? '/todos' : '/registros'),
  })
  assert.ok(
    (await said(copying(other, tableSending({ todos: true })), factsOf())).includes(
      'RED table registros: GET /todos is not in facts.json',
    ),
  )
})

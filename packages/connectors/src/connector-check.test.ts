import assert from 'node:assert/strict'
import test from 'node:test'
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import type { Facts } from '../scripts/facts.ts'
import { NO_FACTS } from '../scripts/facts.ts'
import { checkConnector } from '../scripts/rules.ts'
import { withAgentFacts, withToolFacts } from '../scripts/source.ts'
import type { Table } from './check-fixture.ts'
import { copying, factsOf, reading, said, TABLE, TODAY } from './check-fixture.ts'
import { meuSistema } from './meu-sistema/definition.ts'
import { ADDRESS, ORIGINS, openApi, REQUIRED, STATUS } from './openapi-fixture.ts'

test('a connector that matches its source has nothing to say', async () => {
  assert.deepEqual(await said(meuSistema, factsOf()), [])
})

test('with no facts a connector is not checked, never green', async () => {
  assert.deepEqual(await said(meuSistema, undefined), ['NOT CHECKED connector: no facts.json'])
})

test('a route the source does not have is red', async () => {
  const connector = reading({ request: () => get('/outros') })
  assert.deepEqual(await said(connector, factsOf()), [
    'RED registros: GET /outros is not in facts.json',
  ])
})

test('a part of the route left unfilled is red', async () => {
  const connector = reading({ request: () => get('/registros/{id}') })
  assert.deepEqual(await said(connector, factsOf()), [
    'RED registros: a route with a part left unfilled: /registros/{id}',
  ])
})

test('a parameter the source does not list is red, sent by the probe or only by a filter', async () => {
  const Filter = z.object({ dono: z.string().optional() })
  // The probe names no owner: only the input with every field sends it.
  const connector = reading({
    input: Filter,
    request: (input) => get('/registros', { limit: 5, dono: Filter.parse(input).dono }),
  })
  assert.deepEqual(await said(connector, factsOf()), [
    'RED registros: sends "dono", which the source does not list',
  ])
})

test('a required parameter not sent is red', async () => {
  assert.deepEqual(await said(meuSistema, factsOf(openApi([REQUIRED]))), [
    'RED registros: does not send the required "site"',
  ])
})

test('a list the source pages, read with no paging, is red', async () => {
  const connector = reading({ list: { paging: { kind: 'NONE' }, changed: null } })
  assert.deepEqual(await said(connector, factsOf()), [
    'RED registros: the source pages (limit, cursor) and the read declares no paging',
  ])
})

test('a page larger than the source allows is red', async () => {
  const connector = reading({
    input: z.object({ limit: z.number().optional(), cursor: z.string().optional() }),
    list: {
      paging: { kind: 'CURSOR', cursor: 'cursor', limit: 'limit', max: 500, start: {}, ttlMs: 1 },
      changed: null,
    },
  })
  assert.deepEqual(await said(connector, factsOf()), [
    'RED registros: sends "limit" 500, over the source\'s maximum 100',
  ])
  const narrow = reading({
    list: {
      paging: { kind: 'CURSOR', cursor: 'cursor', limit: 'limit', max: 500, start: {}, ttlMs: 1 },
      changed: null,
    },
  })
  assert.deepEqual(await said(narrow, factsOf()), [
    'RED registros: declares pages of 500, which its own input refuses',
  ])
})

test('an address the scope card did not allow is red', async () => {
  const facts = { ...factsOf(), origins: ['https://api.meu-sistema.invalid'] }
  assert.deepEqual(await said(meuSistema, facts), [
    'RED connector: https://login.meu-sistema.invalid is not an address facts.json allows',
  ])
})

test('a default a table does not send is a question until facts.json answers it', async () => {
  const facts = factsOf(openApi([STATUS]))
  assert.deepEqual(await said(copying(meuSistema), facts), [
    'ASK table registros: "status" is not sent and the source defaults it to "ON"',
  ])
  const answered: Facts = {
    ...facts,
    answers: [
      { table: 'registros', parameter: 'status', default: 'ON', answer: 'gate-2', why: 'count it' },
    ],
  }
  assert.deepEqual(await said(copying(meuSistema), answered), [
    'ANSWERED table registros: "status": gate-2, count it',
  ])
})

test('a table read by the query door is not checked', async () => {
  const table: Table = { ...TABLE, source: { kind: 'TABLE', table: 'T' } }
  assert.deepEqual(await said(copying(meuSistema, table), factsOf()), [
    'NOT CHECKED table registros: read by the query door, no facts',
  ])
})

test('facts by the agent alone, and what they leave out, stay unchecked', async () => {
  const route = 'GET /registros'
  const excerpt = 'GET /registros lists the records'
  const facts = withAgentFacts(NO_FACTS, [{ route, says: { about: 'route' }, excerpt }], {
    address: ADDRESS,
    date: TODAY,
    document: { text: `<p>GET /registros lists the <b>records</b></p>` },
  })
  assert.deepEqual(await said(meuSistema, { ...facts, origins: ORIGINS }), [
    'NOT CHECKED registros: GET /registros: facts by the agent only; open each excerpt',
    'NOT CHECKED registros: the source says nothing about "limit"',
    'NOT CHECKED registros: the source says nothing about "cursor"',
    'NOT CHECKED registros: the source shows no paging; the read declares CURSOR',
  ])
})

test('a source read too long ago is not checked', async () => {
  assert.deepEqual(await said(meuSistema, factsOf(), '2027-02-01'), [
    'NOT CHECKED registros: source read on 2026-12-24, over 35 days ago: read it again with connector-source',
  ])
})

test('a parameter only the agent states, on a route the tool read, is never green', async () => {
  const connector = reading({ request: () => get('/registros', { limit: 5, dono: 'eu' }) })
  const route = 'GET /registros'
  const says = { about: 'parameter' as const, name: 'dono', in: 'query' as const, required: false }
  const excerpt = 'dono filters by owner'
  const from = { address: ADDRESS, date: TODAY, document: { text: excerpt } }
  const facts = withAgentFacts(factsOf(), [{ route, says, excerpt }], from)
  assert.deepEqual(await said(connector, facts), [
    'NOT CHECKED registros: "dono" is stated by the agent only: "dono filters by owner"',
  ])
})

function query(name: string, schema: object) {
  return { name, in: 'query', schema }
}

test('a paging parameter is known by the names providers give it', async () => {
  const connector = reading({ list: { paging: { kind: 'NONE' }, changed: null } })
  const paged = [query('$top', {}), query('$skip', {}), query('page_token', {})]
  const api = openApi(paged)
  api.paths['/registros'].get.parameters.splice(0, 2)
  const found = await said(connector, factsOf(api))
  assert.ok(
    found.includes(
      'RED registros: the source pages ($top, $skip, page_token) and the read declares no paging',
    ),
  )
})

test("the read's own paging marks a parameter, whatever the source calls it", async () => {
  const connector = reading({
    request: (input) => {
      const { limit } = z.object({ limit: z.number().optional() }).parse(input)
      return get('/registros', { quantos: limit })
    },
    list: {
      paging: { kind: 'CURSOR', cursor: 'cursor', limit: 'limit', max: 100, start: {}, ttlMs: 1 },
      changed: null,
    },
  })
  const api = openApi([query('quantos', { type: 'integer', maximum: 50 })])
  api.paths['/registros'].get.parameters.splice(0, 2)
  assert.deepEqual(await said(connector, factsOf(api)), [
    'RED registros: sends "quantos" 100, over the source\'s maximum 50',
  ])
})

test("an agent's correction of a paging mark stands, and is shown", async () => {
  const route = 'GET /registros'
  const stated = ['limit', 'cursor'].map((name) => ({
    route,
    says: {
      about: 'parameter' as const,
      name,
      in: 'query' as const,
      required: false,
      pages: false,
    },
    excerpt: `${name} narrows the rows`,
  }))
  const text = stated.map(({ excerpt }) => excerpt).join('. ')
  const from = { address: ADDRESS, date: TODAY, document: { text } }
  // Read again by the tool, the correction is still there.
  const facts = withToolFacts(withAgentFacts(factsOf(), stated, from), {
    api: openApi(),
    address: ADDRESS,
    date: TODAY,
    routes: [route],
  })
  const unpaged = reading({ list: { paging: { kind: 'NONE' }, changed: null } })
  assert.deepEqual(await said(unpaged, facts), [
    `NOT CHECKED registros: whether "limit" pages is the agent's word: "limit narrows the rows"`,
    `NOT CHECKED registros: whether "cursor" pages is the agent's word: "cursor narrows the rows"`,
  ])
})

test("a table's input goes through the read's own schema, as a copy sends it", async () => {
  const facts = factsOf(openApi([STATUS]))
  const Input = z.object({
    limit: z.number().optional(),
    cursor: z.string().optional(),
    status: z.enum(['ON', 'OFF']).default('OFF'),
  })
  const defaulted = reading({
    input: Input,
    request: (input) => get('/registros', Input.parse(input)),
  })
  assert.deepEqual(await said(copying(defaulted), facts), [])
  const stripping = reading({ request: (input) => get('/registros', Object(input)) })
  const table = { ...TABLE, source: { ...TABLE.source, input: { status: 'OFF' } } }
  assert.deepEqual(await said(copying(stripping, table), facts), [
    'ASK table registros: "status" is not sent and the source defaults it to "ON"',
  ])
  const refused = { ...TABLE, source: { ...TABLE.source, input: { status: 'ANY' } } }
  const found = await said(copying(defaulted, refused), facts)
  assert.match(found.join('\n'), /^RED table registros: the read refuses the table's input: /)
})

test('what the check does not look at is named, never green', async () => {
  const header = { name: 'x-site', in: 'header', required: true, schema: {} }
  assert.deepEqual(await said(meuSistema, factsOf(openApi([header]))), [
    'NOT CHECKED registros: the required header "x-site" is not compared',
  ])
  const unprobed = reading({ probe: () => null })
  assert.ok(
    (await said(unprobed, factsOf(openApi([REQUIRED])))).includes(
      'NOT CHECKED registros: nothing to probe: required parameters and page size not compared',
    ),
  )
  const all = await checkConnector(meuSistema, factsOf(), TODAY)
  assert.deepEqual(
    all.map(({ level, where, what }) => `${level} ${where}: ${what}`),
    ['NOT CHECKED registros: the answer is not compared: rows "items", total "total", errors 429'],
  )
})

test('an answer holds only for the default it answered', async () => {
  const facts: Facts = {
    ...factsOf(openApi([STATUS])),
    answers: [
      {
        table: 'registros',
        parameter: 'status',
        default: 'ACTIVE',
        answer: 'hides-no-row',
        why: 'every row is active',
      },
    ],
  }
  assert.deepEqual(await said(copying(meuSistema), facts), [
    'ASK table registros: "status" is not sent and the source defaults it to "ON"',
  ])
})

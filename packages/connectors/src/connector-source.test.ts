import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { download, parseDocument } from '../scripts/document.ts'
import type { Facts } from '../scripts/facts.ts'
import { NO_FACTS, parseFacts, Refused, routeFor, Statement, sha256 } from '../scripts/facts.ts'
import { extract } from '../scripts/openapi.ts'
import { changedSince, main, withAgentFacts, withToolFacts } from '../scripts/source.ts'
import { ADDRESS, openApi, STATUS } from './openapi-fixture.ts'

const AT = { address: ADDRESS, date: '2026-12-24' }
const ROUTE = 'GET /registros'

function saidBy(facts: Facts, route = ROUTE) {
  return facts.routes[route]?.map((fact) => fact.says)
}

test('an OpenAPI file gives the route, its parameters, rows, total and errors', () => {
  const facts = withToolFacts(NO_FACTS, { ...AT, api: openApi([STATUS]), routes: [ROUTE] })
  assert.deepEqual(saidBy(facts), [
    { about: 'route' },
    { about: 'parameter', name: 'limit', in: 'query', required: false, pages: true, max: 100 },
    { about: 'parameter', name: 'cursor', in: 'query', required: false, pages: true },
    {
      about: 'parameter',
      name: 'status',
      in: 'query',
      required: false,
      default: 'ON',
      values: ['ON', 'OFF'],
    },
    { about: 'rows', field: 'items' },
    { about: 'total', field: 'total' },
    { about: 'error', status: '429' },
  ])
  for (const fact of facts.routes[ROUTE] ?? []) {
    assert.equal(fact.by, 'tool')
    assert.equal(fact.address, ADDRESS)
    assert.equal(fact.date, '2026-12-24')
    assert.equal(fact.sha256, sha256(fact.excerpt))
  }
})

test('a route the file does not have is refused', () => {
  assert.throws(() => extract(openApi(), 'POST /registros'), Refused)
})

test('a prefix the calls carry is recorded with the route, and a part takes one segment', () => {
  const facts = withToolFacts(NO_FACTS, {
    ...AT,
    api: openApi(),
    routes: [ROUTE],
    under: '/ex/{site}',
  })
  function routed(method: 'GET' | 'POST', path: `/${string}`) {
    return routeFor(facts, { method, path })?.route
  }
  assert.equal(routed('GET', '/ex/um/registros'), 'GET /ex/{site}/registros')
  assert.equal(routed('GET', '/ex/um/dois/registros'), undefined)
  assert.equal(routed('POST', '/ex/um/registros'), undefined)
  assert.deepEqual(changedSince(facts, ADDRESS, { api: openApi() }), [])
})

test('reading again keeps what the agent stated, the answers and the other addresses', () => {
  const first = withToolFacts(NO_FACTS, { ...AT, api: openApi(), routes: [ROUTE] })
  const stated = withAgentFacts(
    first,
    [{ route: ROUTE, says: { about: 'total', field: 'x' }, excerpt: 'x counts' }],
    {
      address: 'https://docs.meu-sistema.invalid/page',
      date: AT.date,
      document: { text: 'x counts' },
    },
  )
  // Stated from a description of the same file the tool reads.
  const both = withAgentFacts(
    stated,
    [{ route: ROUTE, says: { about: 'rows', field: 'items' }, excerpt: 'The limit.' }],
    { ...AT, document: { api: openApi() } },
  )
  const answers = [
    { table: 't', parameter: 'p', default: 'A', answer: 'gate-2' as const, why: 'w' },
  ]
  const again = withToolFacts(
    { ...both, answers },
    { ...AT, api: openApi([STATUS]), routes: [ROUTE] },
  )
  assert.deepEqual(again.answers, answers)
  const by = again.routes[ROUTE]?.map((fact) => fact.by) ?? []
  assert.equal(by.filter((who) => who === 'agent').length, 2)
  assert.equal(by.filter((who) => who === 'tool').length, 7)
})

test('an excerpt the text does not hold is refused', () => {
  assert.throws(
    () =>
      withAgentFacts(NO_FACTS, [{ route: ROUTE, says: { about: 'route' }, excerpt: 'no such' }], {
        ...AT,
        document: { text: 'GET /registros' },
      }),
    /does not hold the excerpt/,
  )
})

test('a page is compared by the cited excerpt, not the whole page', () => {
  const facts = withAgentFacts(
    NO_FACTS,
    [{ route: ROUTE, says: { about: 'route' }, excerpt: 'pages of 50 rows' }],
    { ...AT, document: { text: '<h1>Build 1</h1><p>pages of <code>50</code> rows</p>' } },
  )
  assert.deepEqual(
    changedSince(facts, ADDRESS, { text: '<h1>Build 2</h1><p>pages of 50 rows</p>' }),
    [],
  )
  assert.deepEqual(changedSince(facts, ADDRESS, { text: 'pages of 100 rows' }), [
    { route: ROUTE, what: 'route: the excerpt is gone' },
  ])
})

test('a changed, new or gone fact is named, and a reworded description is not', () => {
  const facts = withToolFacts(NO_FACTS, { ...AT, api: openApi(), routes: [ROUTE] })
  const reworded = openApi()
  const [limit] = reworded.paths['/registros'].get.parameters
  assert.ok(limit)
  Object.assign(limit, { description: 'Another text.' })
  assert.deepEqual(changedSince(facts, ADDRESS, { api: reworded }), [])

  const changed = openApi([STATUS])
  const [smaller] = changed.paths['/registros'].get.parameters
  assert.ok(smaller)
  Object.assign(smaller, { schema: { type: 'integer', maximum: 50 } })
  assert.deepEqual(changedSince(facts, ADDRESS, { api: changed }), [
    { route: ROUTE, what: 'parameter query limit: changed' },
    { route: ROUTE, what: 'parameter query status: new' },
  ])
  assert.deepEqual(changedSince(facts, ADDRESS, { api: { openapi: '3.1.0', paths: {} } }), [
    { route: ROUTE, what: 'the route is gone' },
  ])
})

test('a hand-edited excerpt or a machine path does not read', () => {
  const facts = withToolFacts(NO_FACTS, { ...AT, api: openApi(), routes: [ROUTE] })
  const [first, ...rest] = facts.routes[ROUTE] ?? []
  assert.ok(first)
  for (const forged of [
    { ...first, excerpt: 'edited' },
    { ...first, address: 'file:///tmp/openapi.json' },
  ])
    assert.throws(
      () => parseFacts(JSON.stringify({ ...facts, routes: { [ROUTE]: [forged, ...rest] } }), 'f'),
      Refused,
    )
})

test('a text that is not an OpenAPI file stays a text', () => {
  assert.deepEqual(parseDocument('# A page\n\nGET /registros'), {
    text: '# A page\n\nGET /registros',
  })
})

test('--check names what changed and writes nothing', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'source-'))
  const copy = join(dir, 'openapi.json')
  const facts = join(dir, 'facts.json')
  const said: string[] = []
  t.mock.method(console, 'log', (line: string) => said.push(line))
  writeFileSync(copy, JSON.stringify(openApi()))
  await main(['sistema', ADDRESS, '--file', copy, '--facts', facts, '--route', ROUTE])
  const written = readFileSync(facts, 'utf8')
  assert.equal(parseFacts(written, facts).routes[ROUTE]?.length, 6)

  const check = ['sistema', '--check', ADDRESS, '--file', copy, '--facts', facts]
  process.exitCode = 0
  await main(check)
  assert.equal(process.exitCode, 0)

  writeFileSync(copy, JSON.stringify(openApi([STATUS])))
  await main(check)
  assert.equal(process.exitCode, 1)
  process.exitCode = 0
  assert.ok(said.some((line) => line.startsWith('CHANGED GET /registros: parameter query status')))
  assert.equal(readFileSync(facts, 'utf8'), written)
})

function operationWith(get: object, components: object = {}) {
  return { openapi: '3.1.0', paths: { '/x': { get } }, components }
}

test('a reference that points at nothing is refused, never read as absent', () => {
  for (const parameters of [
    [{ $ref: '#/components/parameters/Status' }],
    [{ name: 'status', in: 'query', schema: { $ref: '#/components/schemas/Status' } }],
  ])
    assert.throws(() => extract(operationWith({ parameters }), 'GET /x'), /points at nothing/)
})

test('a schema that holds itself is read once', () => {
  const schema = { $ref: '#/components/schemas/Node' }
  const Node = { allOf: [schema], properties: { total: { type: 'integer' } } }
  const api = operationWith(
    { responses: { '200': { content: { 'application/json': { schema } } } } },
    { schemas: { Node } },
  )
  assert.deepEqual(
    extract(api, 'GET /x').map(({ says }) => says.about),
    ['route', 'rows', 'total'],
  )
})

test('a reworded error description changes nothing', () => {
  function api(description: string) {
    return operationWith({ responses: { '429': { description } } })
  }
  const facts = withToolFacts(NO_FACTS, { ...AT, api: api('Too many'), routes: ['GET /x'] })
  assert.deepEqual(changedSince(facts, ADDRESS, { api: api('Too many requests') }), [])
})

test('an excerpt is found through the entities a page writes it with', () => {
  const facts = withAgentFacts(
    NO_FACTS,
    [{ route: ROUTE, says: { about: 'route' }, excerpt: "the company's rows" }],
    { ...AT, document: { text: '<p>the company&#x27;s&nbsp;rows</p>' } },
  )
  assert.equal(facts.routes[ROUTE]?.length, 1)
})

function statusOf(parameter: object, extra: object = {}) {
  const api = operationWith({ parameters: [parameter] }, extra)
  return extract(api, 'GET /x')
    .map(({ says }) => (says.about === 'parameter' ? says.default : undefined))
    .filter((value) => value !== undefined)
}

test('a default is read wherever the schema writes it', () => {
  const on = { type: 'string', default: 'ON' }
  const schemas = { schemas: { Status: { type: 'string' } } }
  for (const schema of [
    { allOf: [on] },
    { anyOf: [on, { type: 'null' }] },
    { oneOf: [{ type: 'integer' }, on] },
    { $ref: '#/components/schemas/Status', default: 'ON' },
  ])
    assert.deepEqual(statusOf({ name: 'status', in: 'query', schema }, schemas), ['ON'])
  assert.deepEqual(
    statusOf({ name: 'status', in: 'query', content: { 'application/json': { schema: on } } }),
    ['ON'],
  )
})

test('a Swagger 2.0 file is not read as OpenAPI', () => {
  const swagger = JSON.stringify({ swagger: '2.0', paths: {} })
  assert.deepEqual(parseDocument(swagger), { text: swagger })
})

test('an excerpt holds the name and every value it states, or a change in the page is not seen', () => {
  const dono = { about: 'parameter' as const, name: 'dono', in: 'query' as const, required: false }
  function read(more: object, excerpt: string): boolean {
    return Statement.safeParse({ route: ROUTE, says: { ...dono, ...more }, excerpt }).success
  }
  assert.equal(read({}, 'e'), false)
  assert.equal(read({}, 'donos'), false)
  assert.equal(read({}, 'abandono'), false)
  assert.equal(read({}, 'dono filters'), true)
  for (const [more, excerpt] of [
    [{ default: false }, 'dono is a flag, "default": "false"'],
    [{ max: 1000 }, 'dono takes 1 to 1,000'],
    [{ min: 1 }, 'dono takes 1 to 9'],
    [{ values: ['A', 'B'] }, 'dono is A or B'],
    [{ default: ['A', 'B'] }, 'dono starts as A, B'],
  ] as const) {
    assert.equal(read(more, excerpt), true, excerpt)
    assert.equal(read(more, 'dono filters'), false, excerpt)
  }
  const written = withAgentFacts(NO_FACTS, [{ route: ROUTE, says: dono, excerpt: 'e' }], {
    ...AT,
    document: { text: 'e' },
  })
  assert.throws(() => parseFacts(JSON.stringify(written), 'f'), Refused)
})

test('words in angle brackets are found only where the page has them', () => {
  function stated(text: string) {
    const says = { about: 'route' as const }
    return withAgentFacts(NO_FACTS, [{ route: ROUTE, says, excerpt: '<dono>' }], {
      ...AT,
      document: { text },
    })
  }
  assert.throws(() => stated('<p>GET /registros</p>'), /does not hold the excerpt/)
  assert.equal(stated('GET /registros/<dono>').routes[ROUTE]?.length, 1)
})

test('a fact of the tool edited by hand is named by --check', () => {
  const facts = withToolFacts(NO_FACTS, { ...AT, api: openApi([STATUS]), routes: [ROUTE] })
  const edited = facts.routes[ROUTE]?.map((fact) =>
    fact.says.about === 'parameter' && fact.says.name === 'status'
      ? { ...fact, says: { ...fact.says, default: undefined } }
      : fact,
  )
  assert.ok(edited)
  const hand = { ...facts, routes: { [ROUTE]: edited } }
  assert.deepEqual(changedSince(hand, ADDRESS, { api: openApi([STATUS]) }), [
    { route: ROUTE, what: 'parameter query status: changed' },
  ])
})

test('a file over the cap is refused', async (t) => {
  const huge = new Uint8Array(21 * 1024 * 1024)
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(new Response(huge)))
  await assert.rejects(download(ADDRESS), /over 20 MiB/)
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { extract } from '../scripts/openapi.ts'
import { apiOf, query } from './openapi-fixture.ts'

const ROUTE = 'GET /registros'
const REPEATED = 'a list is the name repeated (a=1&a=2), and the kit sends one value per name'

/** What the file says of the one parameter it has, without its name, place and need. */
function saidOf(schema: object, more: object = {}) {
  const facts = extract(apiOf([{ ...query('p', schema), ...more }]), ROUTE)
  return facts.flatMap(({ says }) => {
    if (says.about !== 'parameter') return []
    const { about: _about, name: _name, in: _in, required: _required, ...rest } = says
    return [rest]
  })
}

test('a limit is kept as the file writes it, exclusive ones in both versions', () => {
  assert.deepEqual(saidOf({ type: 'integer', minimum: 1, maximum: 9 }), [{ min: 1, max: 9 }])
  assert.deepEqual(saidOf({ exclusiveMinimum: 0, exclusiveMaximum: 9 }), [{ above: 0, below: 9 }])
  assert.deepEqual(
    saidOf({ minimum: 0, exclusiveMinimum: true, maximum: 9, exclusiveMaximum: true }),
    [{ above: 0, below: 9 }],
  )
  assert.deepEqual(saidOf({ type: 'boolean' }), [{ values: [true, false] }])
  assert.deepEqual(saidOf({ const: 'A' }), [{ values: ['A'] }])
})

test('the limits of a list are those of each item', () => {
  const list = { type: 'array', items: { enum: ['A', 'B'] } }
  assert.deepEqual(saidOf(list, { explode: false }), [{ values: ['A', 'B'], list: true }])
  assert.deepEqual(saidOf(list), [{ values: ['A', 'B'], list: true, also: [REPEATED] }])
})

test('a limit no fact holds is named, and a note is not', () => {
  assert.deepEqual(
    saidOf({ type: 'string', pattern: '^a', maxLength: 9, description: 'x', 'x-own': 1 }),
    [{ unread: ['pattern', 'maxLength'] }],
  )
  // Two ways to fill it, one with no list: neither is compared.
  assert.deepEqual(saidOf({ oneOf: [{ enum: ['A'] }, { type: 'integer', maximum: 5 }] }), [
    { unread: ['its alternatives'] },
  ])
  assert.deepEqual(saidOf({ oneOf: [{ enum: ['A'] }, { enum: ['B'] }] }), [{ values: ['A', 'B'] }])
  assert.deepEqual(saidOf({ anyOf: [{ maximum: 5 }, { type: 'null' }] }), [{ max: 5 }])
})

test('the fields of an object are named with their defaults', () => {
  const properties = { status: { default: 'ACTIVE' }, dono: { type: 'string' } }
  assert.deepEqual(saidOf({ type: 'object', properties }), [
    { inside: ['status (default "ACTIVE")', 'dono'] },
  ])
})

test('what a path shares by reference and what it writes beside it both count', () => {
  const api = apiOf([query('p', {})])
  const { get } = api.paths['/registros']
  const shared = {
    ...api,
    paths: { '/registros': { $ref: '#/components/item', parameters: [query('q', {})] } },
    components: { item: { get } },
  }
  assert.deepEqual(
    extract(shared, ROUTE).flatMap(({ says }) => (says.about === 'parameter' ? [says.name] : [])),
    ['q', 'p'],
  )
})

function answersOf(answer: object, more: object = {}) {
  return extract(apiOf([], answer, more), ROUTE)
    .map(({ says }) => says)
    .filter(({ about }) => about === 'rows' || about === 'error')
}

test('a list of the answer is found at any depth, and its absence only where the file shows it', () => {
  const list = { type: 'array', items: { type: 'string' } }
  const error = { about: 'error', status: '429' }
  const deep = { properties: { data: { properties: { mais: { properties: { itens: list } } } } } }
  assert.deepEqual(answersOf(deep), [{ about: 'rows', field: 'data.mais.itens' }, error])
  assert.deepEqual(answersOf(list), [{ about: 'rows', field: '' }, error])
  assert.deepEqual(answersOf({ properties: { id: { type: 'string' } } }), [
    { about: 'rows', field: null },
    error,
  ])
  for (const open of [
    {},
    { type: 'object' },
    { properties: { data: { type: 'object' } } },
    { oneOf: [list, { type: 'string' }] },
  ])
    assert.deepEqual(answersOf(open), [error])
})

test('every status outside 2xx is an error, a range and the default too', () => {
  const responses = { '4XX': {}, default: {}, '302': {} }
  assert.deepEqual(answersOf({}, { responses }), [
    { about: 'error', status: '302' },
    { about: 'error', status: '4XX' },
    { about: 'error', status: 'default' },
  ])
})

/** What the file says of the route beside its parameters. */
function routeSaid(more: object, api: object = {}) {
  const facts = extract({ ...apiOf([], undefined, more), ...api }, ROUTE)
  return facts.flatMap(({ says }) => (says.about === 'route' ? [says.also ?? []] : []))[0]
}

test('what the file says beside a schema is named, never dropped', () => {
  assert.deepEqual(saidOf({}, { deprecated: true, style: 'deepObject', allowReserved: true }), [
    { also: ['deprecated', 'written in style deepObject', 'allowReserved'] },
  ])
  assert.deepEqual(saidOf({}, { deprecated: false, example: 'x', 'x-own': 1 }), [{}])
  const scopes = [{ OAuth2: ['read:work'] }, { basicAuth: [] }]
  const form = { content: { 'application/x-www-form-urlencoded': { schema: {} } } }
  assert.deepEqual(routeSaid({ deprecated: true, requestBody: form, callbacks: {} }), [
    'deprecated',
    'callbacks',
    'a body only as application/x-www-form-urlencoded, and the kit sends JSON',
  ])
  assert.deepEqual(routeSaid({ security: scopes }), ['the login scopes read:work'])
  // The file's own security holds for an operation that says none; an empty one asks none.
  assert.deepEqual(routeSaid({}, { security: scopes }), ['the login scopes read:work'])
  assert.deepEqual(routeSaid({ security: [] }, { security: scopes }), [])
})

test('a default written only in a description is marked', () => {
  const prose = { type: 'string', description: 'Defaults to live.' }
  assert.deepEqual(saidOf(prose), [{ proseDefault: true }])
  assert.deepEqual(saidOf({}, { description: 'By default, all.' }), [{ proseDefault: true }])
  // A stated default is compared, so its prose adds nothing.
  assert.deepEqual(saidOf({ ...prose, default: 'live' }), [{ default: 'live' }])
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { extract } from '../scripts/openapi.ts'
import { apiOf, query } from './openapi-fixture.ts'

const ROUTE = 'GET /registros'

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
  assert.deepEqual(saidOf({ type: 'array', items: { enum: ['A', 'B'] } }), [
    { values: ['A', 'B'], list: true },
  ])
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

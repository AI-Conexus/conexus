import assert from 'node:assert/strict'
import test from 'node:test'
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import {
  copying,
  factsOf,
  lines,
  paged,
  reading,
  said,
  tableSending,
  UNPAGED,
} from './check-fixture.ts'
import { ADDRESS, apiOf, CURSOR, LIMIT, openApi, query, STATUS } from './openapi-fixture.ts'

const Status = z.object({
  limit: z.number().optional(),
  cursor: z.string().optional(),
  status: z.string().optional(),
  dias: z.number().optional(),
})
const filtering = reading({
  input: Status,
  request: (input) => get('/registros', Status.parse(input)),
})

test('a value the source does not take is red, so it never answers the question', async () => {
  const days = query('dias', { type: 'integer', maximum: 90, default: 30 })
  const facts = factsOf(openApi([STATUS, days]))
  const found = await said(copying(filtering, tableSending({ status: 'ALL', dias: 900 })), facts)
  assert.deepEqual(
    found.filter((line) => line.includes('table')),
    [
      'RED table registros: sends "status" ALL, not one of ON, OFF',
      'RED table registros: sends "dias" 900, over the source\'s maximum 90',
    ],
  )
  const right = copying(filtering, tableSending({ status: 'OFF', dias: 90 }))
  const kept = await lines(right, facts)
  assert.deepEqual(
    kept.filter((line) => line.includes('table') && !line.startsWith('OK')),
    [],
  )
  // Written in the read's own code, or listed by its own input.
  const fixed = reading({ request: () => get('/registros', { limit: 5, status: 'ALL' }) })
  assert.ok(
    (await said(fixed, facts)).includes('RED registros: sends "status" ALL, not one of ON, OFF'),
  )
  const Listed = Status.extend({ status: z.enum(['ON', 'ALL']).optional() })
  const listing = reading({
    input: Listed,
    request: (input) => get('/registros', Listed.parse(input)),
  })
  assert.ok(
    (await said(listing, facts)).includes(
      'RED registros: its input takes "status" ALL, not one of ON, OFF',
    ),
  )
})

test('a limit is read in each way a source writes it', async () => {
  const Days = z.object({ dias: z.number() })
  function sending(dias: number) {
    return reading({
      input: Days,
      probe: () => ({ dias }),
      ...UNPAGED,
      request: () => get('/registros', { dias }),
    })
  }
  for (const [schema, value, why] of [
    [{ exclusiveMaximum: 90 }, 90, "not below the source's limit 90"],
    [{ maximum: 90, exclusiveMaximum: true }, 90, "not below the source's limit 90"],
    [{ minimum: 10, maximum: 90 }, 5, "under the source's minimum 10"],
    [{ exclusiveMinimum: 0, maximum: 90 }, 0, "not above the source's limit 0"],
    [{ const: 30 }, 5, 'not one of 30'],
    [{ allOf: [{ maximum: 90 }, { maximum: 50 }] }, 60, "over the source's maximum 50"],
  ] as const) {
    const facts = factsOf(apiOf([query('dias', { type: 'integer', ...schema })]))
    const found = await said(sending(value), facts)
    assert.ok(found.includes(`RED registros: sends "dias" ${value}, ${why}`), found.join('\n'))
  }
})

test('each item of a list is compared, however it is sent', async () => {
  const list = query('status', { type: 'array', items: { type: 'string', enum: ['ON', 'OFF'] } })
  const facts = factsOf(openApi([list, query('dias', {})]))
  async function table(status: string) {
    const all = await lines(copying(filtering, tableSending({ status })), facts)
    return all.filter((line) => line.startsWith('RED'))
  }
  assert.deepEqual(await table('ON,OFF'), [])
  assert.deepEqual(await table('ON,ALL'), [
    'RED table registros: sends "status" ON,ALL, not one of ON, OFF',
  ])
})

test('a value only one input sends is said, and one past the source is red', async () => {
  const All = Status.pick({ limit: true, cursor: true }).extend({ todos: z.boolean().optional() })
  // The probe sends `status=ON`; one input makes the read's code send another.
  const connector = reading({
    input: All,
    request: (input) => {
      const { todos, ...rest } = All.parse(input)
      return get('/registros', { ...rest, status: todos ? 'all' : 'ON' })
    },
  })
  const found = await said(connector, factsOf(openApi([STATUS])))
  const other = 'NOT CHECKED registros: the other values of "status": only an input fills them'
  assert.ok(found.includes(other), found.join('\n'))

  // The declared page is the source's maximum, and the input takes far more.
  const Wide = Status.pick({ cursor: true }).extend({
    limit: z.int().min(1).max(5000).optional(),
  })
  const wide = reading({
    input: Wide,
    ...paged(100),
    request: (input) => get('/registros', Wide.parse(input)),
  })
  assert.deepEqual(
    (await said(wide, factsOf())).filter((line) => line.startsWith('RED')),
    ['RED registros: its input takes "limit" 5000, over the source\'s maximum 100'],
  )
})

test('what to act on leads the report, and what places share is one line', async () => {
  const [first] = reading({}).operations
  assert.ok(first)
  const twice = { ...reading({}), operations: [first, Object.assign({}, first, { id: 'outros' })] }
  // The table's question comes after both reads in the connector, and before them in the report.
  const found = await lines(copying(twice), factsOf(openApi([STATUS])))
  const levels = found.map((line) => line.slice(0, line.indexOf(' ')))
  assert.deepEqual(
    levels.filter((level, at) => level !== levels[at - 1]),
    ['ASK', 'NOT', 'OK'],
  )
  const answer = 'rows "items", total "total", errors 429'
  assert.deepEqual(found.filter((line) => line.startsWith('NOT')).slice(-2), [
    `NOT CHECKED registros, outros: it never sends what the source defaults: status ("ON")`,
    `NOT CHECKED the answer is read by the connector's code: registros (${answer}); outros (${answer})`,
  ])
})

test('what the source says beside a schema is reported for a filter only an input fills', async () => {
  const Filtered = Status.pick({ limit: true, cursor: true }).extend({
    status: z.array(z.enum(['ON', 'OFF'])).optional(),
  })
  // The probe sends no filter.
  const connector = reading({
    input: Filtered,
    request: (input) => {
      const { status, ...rest } = Filtered.parse(input)
      return get('/registros', { ...rest, status: status?.join(',') })
    },
  })
  const list = { type: 'array', items: { type: 'string', enum: ['ON', 'OFF'] } }
  const status = { ...query('status', list), deprecated: true }
  const operation = {
    security: [{ OAuth2: ['read:work'] }],
    requestBody: { content: { 'application/json': { schema: {} } }, links: {} },
  }
  const found = await lines(
    connector,
    factsOf(apiOf([LIMIT, CURSOR, status], undefined, operation)),
  )
  const repeated = 'a list is the name repeated (a=1&a=2), and the kit sends one value per name'
  assert.deepEqual(
    found.filter((line) => line.includes('the source also says')),
    [
      'NOT CHECKED registros: the source also says of this route: the login scopes read:work; links',
      `NOT CHECKED registros: the source also says of "status": deprecated; ${repeated}`,
    ],
  )
  // What is not compared never hides where the facts were read from.
  assert.ok(found.some((line) => line.startsWith(`OK registros: read from ${ADDRESS}`)))
})

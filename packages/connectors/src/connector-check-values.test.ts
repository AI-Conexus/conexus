import assert from 'node:assert/strict'
import test from 'node:test'
import { get } from '@conexus/connector-sdk'
import { z } from 'zod'
import { copying, factsOf, lines, reading, said, tableSending, UNPAGED } from './check-fixture.ts'
import { apiOf, openApi, query, STATUS } from './openapi-fixture.ts'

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

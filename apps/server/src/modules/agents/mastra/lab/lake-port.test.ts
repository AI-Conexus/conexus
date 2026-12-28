import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PersonId } from '@conexus/contracts'
import { lakeReadingOn } from '../../../data/test-lake-world.ts'
import { labLakePort } from './lake-port.ts'

test("the Lab reads only the configured company's lake, as the configured person, and each read is recorded", async (t) => {
  const on = await lakeReadingOn(t)
  const port = labLakePort(on.hub.data, {
    companyId: on.companyId,
    personId: PersonId.parse(on.ana.id),
  })
  const described = await port.describe()
  assert.equal(described.kind, 'CATALOG')
  const answer = await port.read({ kind: 'QUERY', sql: 'select * from sankhya__notas' })
  assert.equal(answer.kind, 'ROWS', JSON.stringify(answer))
  assert.deepEqual(
    await on.rows(
      `select company_id, person_id, agent, verb, query from data.data_read order by at desc limit 1`,
    ),
    [
      {
        company_id: on.companyId,
        person_id: on.ana.id,
        agent: 'EXPLORER',
        verb: 'QUERY',
        query: 'select * from sankhya__notas',
      },
    ],
  )
  const stranger = await on.stranger()
  const outside = labLakePort(on.hub.data, {
    companyId: on.companyId,
    personId: PersonId.parse(stranger.id),
  })
  await assert.rejects(outside.read({ kind: 'QUERY', sql: 'select 1' }))
})

// Defect: a command over a version its author saw, such as an approval, acts over another one.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestDatabase } from '../../testing/test-database.ts'
import { openOnlyAt } from './edit-open.ts'

test('o comando age só sobre a versão vista: com outra é recusado, e repetido responde o já feito', async (t) => {
  const { database } = await createTestDatabase(t)
  const acted: string[] = []
  function act(seen: string, current: string, done?: string) {
    return openOnlyAt(seen).commit((work) => database.installation(work), {
      lock: async () => undefined,
      current: async () => current,
      already: async () => done,
      write: async () => {
        acted.push(seen)
        return 'acted'
      },
    })
  }

  assert.equal((await act('v1', 'v1')).answer, 'acted')
  await assert.rejects(act('v1', 'v2'), { code: 'WRITE_STALE' })
  assert.equal((await act('v1', 'v2', 'already acted')).answer, 'already acted')
  assert.deepEqual(acted, ['v1'])
})

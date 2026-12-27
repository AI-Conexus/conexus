import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { getCompany } from '@conexus/contracts'
import { createHarness, DESKTOP, ok } from './layout-harness.ts'
import { COMPANY } from './src/platform/fixtures.ts'
import { mayOf } from './src/platform/test-may.ts'
import { STATES } from './sweep-states.ts'

const harness = createHarness(import.meta.dirname)
before(() => harness.start())
after(async () => {
  await harness.stop()
  assert.deepEqual(harness.unanswered, [], 'the page asked the Hub for something no reply covers')
})

const API = `/api/companies/${COMPANY.id}`

// A member who was granted a Prata table opens it on one read of it and its rows: no list of the
// lake's copies or of the treated tables (#2271 criterion 19).
test('uma leitura: a tabela da Prata de um membro não pede lista inteira', async () => {
  const state = STATES.find((one) => one.name === 'Dados, a tabela tratada')
  assert.ok(state, 'the sweep lacks the treated table')
  const page = await harness.open(state.path, {
    viewport: DESKTOP,
    replies: {
      ...state.replies,
      [`GET ${API}`]: ok(getCompany, {
        company: COMPANY,
        role: 'member',
        mayInviteAs: [],
        may: mayOf('member'),
      }),
    },
  })
  await page.locator('table, [role=grid]').first().waitFor()
  const lists = page.seen
    .map(({ path }) => path.slice(API.length))
    .filter((path) => path === '/lake-tables' || path === '/data/treated')
  assert.deepEqual(lists, [])
  assert.deepEqual(page.problems, [])
  await page.close()
})

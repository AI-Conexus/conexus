import assert from 'node:assert/strict'
import { test } from 'node:test'
import { post } from '../identity/test-hub.ts'
import { memberOn } from '../identity/test-library.ts'
import { demote, revokedMidway } from '../identity/test-races.ts'
import { companyWithMember } from './test-company-with-member.ts'

test('criar com o papel tirado ao mesmo tempo: a empresa trava antes da admissão, a retirada espera e nada se prende (40P01)', async (t) => {
  const { hub, ana, companyId, projects } = await companyWithMember(t)
  const bia = await memberOn(
    hub,
    companyId,
    { name: 'Bia Souza', email: 'bia@example.test' },
    'admin',
  )
  const [made, taken] = await revokedMidway(
    hub,
    {
      text: 'select 1 from auth.member where company_id = $1 and user_id = $2 for update',
      values: [companyId, bia.id],
    },
    () => post(hub, bia, projects, { name: 'Pedidos' }),
    () => demote(hub, ana, companyId, bia),
  )
  assert.deepEqual([made.statusCode, taken.statusCode], [201, 200], made.body)
})

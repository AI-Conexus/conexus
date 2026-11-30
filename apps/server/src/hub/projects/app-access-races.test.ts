import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Person } from '../identity/test-hub.ts'
import { CARLA, call, personOn } from '../identity/test-hub.ts'
import { memberOn } from '../identity/test-library.ts'
import { demote, revokedMidway } from '../identity/test-races.ts'
import { appCompany } from './test-app-company.ts'

test('trocar e tirar com o papel tirado ao mesmo tempo: a empresa trava antes da admissão, a retirada espera e nada se prende (40P01)', async (t) => {
  const c = await appCompany(t)
  const { hub, ana, companyId, access } = c
  const carla = await personOn(hub, CARLA)
  await c.admit(carla, CARLA.email, 'vendedor')
  const one = `${access}/${carla.id}`
  const held = 'select 1 from auth.member where company_id = $1 and user_id = $2 for update'
  for (const [name, status, request] of [
    ['trocar', 200, (bia: Person) => call(hub, bia, 'PUT', one, { role: 'gerente' })],
    ['tirar', 204, (bia: Person) => call(hub, bia, 'DELETE', one)],
  ] as const) {
    const email = `${name}@example.test`
    const bia = await memberOn(hub, companyId, { name: `Bia ${name}`, email }, 'admin')
    const [asked, taken] = await revokedMidway(
      hub,
      { text: held, values: [companyId, bia.id] },
      () => request(bia),
      () => demote(hub, ana, companyId, bia),
    )
    assert.deepEqual([asked.statusCode, taken.statusCode], [status, 200], `${name}: ${asked.body}`)
  }
})

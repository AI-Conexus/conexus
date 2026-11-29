import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queued, withOwnerLock } from '../../platform/test-database.ts'
import { companyWithMember } from '../projects/test-company-with-member.ts'
import { CARLA, post } from './test-hub.ts'
import { createRoleOf, memberOn, updateRoleOf } from './test-library.ts'
import { revokedMidway } from './test-races.ts'
import { ATENDENTE } from './test-roles.ts'

const ROLE = 'atendente'
const HELD_ROLE = `select 1 from auth.organization_role where company_id = $1 and role = '${ROLE}' for update`

async function companyWithAttendant(t: Parameters<typeof companyWithMember>[0]) {
  const company = await companyWithMember(t)
  const created = await createRoleOf(company.hub, company.ana, company.companyId, ATENDENTE)
  assert.equal(created.statusCode, 200, created.body)
  const carla = await memberOn(company.hub, company.companyId, CARLA, ROLE)
  return { ...company, carla }
}

test('trava e pergunta: a escrita do Hub espera a linha do papel, a update-role espera a escrita, e as duas terminam sem impasse', async (t) => {
  const { hub, ana, carla, companyId, projects } = await companyWithAttendant(t)
  const [made, updated] = await revokedMidway(
    hub,
    { text: HELD_ROLE, values: [companyId] },
    () => post(hub, carla, projects, { name: 'Pedidos' }),
    () => updateRoleOf(hub, ana, companyId, ROLE, { sankhya: ['clientes'] }),
  )
  assert.deepEqual([made.statusCode, updated.statusCode], [201, 200], made.body)
})

test('o papel perde a ação enquanto a escrita espera: a escrita lê a linha gravada depois e não termina', async (t) => {
  const { hub, carla, companyId, projects } = await companyWithAttendant(t)
  const taken = JSON.stringify({ connector_sankhya: ['pedidos'] })
  const made = await withOwnerLock(
    hub.test,
    `update auth.organization_role set permission = $2 where company_id = $1 and role = '${ROLE}'`,
    [companyId, taken],
    async (release) => {
      const asked = post(hub, carla, projects, { name: 'Pedidos' })
      await queued(hub.test, 1, asked)
      await release()
      return asked
    },
  )
  assert.equal(made.statusCode, 404, made.body)
  const rows = await hub.test.asOwner('select 1 from projects.project where company_id = $1', [
    companyId,
  ])
  assert.deepEqual(rows, [])
})

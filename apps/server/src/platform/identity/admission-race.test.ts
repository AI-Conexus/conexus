import assert from 'node:assert/strict'
import { test } from 'node:test'
import { companyWithMember } from '../../modules/projects/test-company-with-member.ts'
import { queued, withOwnerLock } from '../../testing/test-database.ts'
import { CARLA, call, post } from '../../testing/test-hub.ts'
import { memberOn } from './test-library.ts'

test('o papel perde a ação enquanto a escrita espera a linha do membro: a escrita lê o papel gravado depois e não termina', async (t) => {
  const { hub, ana, companyId, projects } = await companyWithMember(t)
  const admin = await memberOn(hub, companyId, CARLA, 'admin')
  const made = await post(hub, ana, projects, { name: 'Pedidos' })
  assert.equal(made.statusCode, 201, made.body)
  const url = `${projects}/${Object(made.json()).project.id}`
  const deleted = await withOwnerLock(
    hub.test,
    `update auth.member set role = 'member' where company_id = $1 and user_id = $2`,
    [companyId, admin.id],
    async (release) => {
      const asked = call(hub, admin, 'DELETE', url, { name: 'Pedidos' })
      await queued(hub.test, 1, asked)
      await release()
      return asked
    },
  )
  assert.equal(deleted.statusCode, 404, deleted.body)
  const rows = await hub.test.asOwner('select 1 from projects.project where company_id = $1', [
    companyId,
  ])
  assert.equal(rows.length, 1)
})

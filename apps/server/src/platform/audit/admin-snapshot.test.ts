import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ANA_OWNER, BRUNO } from '../../testing/test-hub.ts'
import { companyOn, memberOn, removeMemberOf } from '../identity/test-library.ts'
import { change, world } from '../identity/test-members.ts'
import { groupsOf } from '../identity/test-teams.ts'
import { recorded } from './test-admin-entries.ts'

test('audit keeps the names recorded at the time of the act', async (t) => {
  const { hub, ana, companyId } = await companyOn(t)
  const bruno = await memberOn(hub, companyId, BRUNO, 'member')
  const removed = await removeMemberOf(hub, ana, companyId, bruno.id)
  assert.equal(removed.statusCode, 200, removed.body)
  await groupsOf(hub, companyId).made(ana, 'Sales')
  const before = await recorded(hub, ana, companyId)
  assert.equal(before.length, 2)
  await hub.test.asOwner('update auth.user set name = $1 where id = $2', ['New Name', ana.id])
  assert.deepEqual(await recorded(hub, ana, companyId), before)
  await hub.test.asOwner('delete from auth.user where id = $1', [bruno.id])
  assert.deepEqual(await recorded(hub, ana, companyId), before)
  assert.deepEqual(
    await hub.test.asOwner(
      'select kind, actor_name, subject_name from audit.admin_entry order by kind',
    ),
    [
      { kind: 'MEMBER_REMOVED', actor_name: ANA_OWNER.name, subject_name: BRUNO.name },
      { kind: 'TEAM_CREATED', actor_name: ANA_OWNER.name, subject_name: null },
    ],
  )
})

test('refusing the snapshot rolls back the administrative act in the same transaction', async (t) => {
  const w = await world(t)
  const { hub, companyId } = w
  const { ana, central, davi } = w.people
  await hub.test.asOwner(`alter table audit.admin_entry add constraint planted_snapshot_refusal
    check (subject_name is null) not valid`)
  const refused = await change(w, central, davi, 'admin', 'member')
  assert.equal(refused.statusCode, 500, refused.body)
  assert.deepEqual(
    await hub.test.asOwner('select role from auth.member where company_id = $1 and user_id = $2', [
      companyId,
      davi.id,
    ]),
    [{ role: 'member' }],
  )
  assert.deepEqual(await recorded(hub, ana, companyId), [])
})

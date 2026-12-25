import assert from 'node:assert/strict'
import { test } from 'node:test'
import { queued, withOwnerLock } from '../../platform/test-database.ts'
import { codeOf } from './test-library.ts'
import { change, changeSeen, roleOf, world } from './test-members.ts'

const ADMIN_LINES =
  "select actor_id, actor_kind, subject_person_id, detail from audit.admin_entry where kind = 'MEMBER_ROLE_CHANGED' order by at, actor_kind"

test('o administrador troca o papel de quem não é dono e o registro o nomeia como MEMBER; quem troca o próprio, como SELF', async (t) => {
  const w = await world(t)
  const { bruno, davi } = w.people
  assert.equal((await changeSeen(w, bruno, davi, 'developer')).statusCode, 200)
  const own = await changeSeen(w, bruno, bruno, 'member')
  assert.equal(own.statusCode, 200, own.body)
  // Bruno is a member now, and his own row says what a member may do to it.
  assert.deepEqual(Object(own.json()).member.mayChangeTo, [])
  assert.deepEqual(await w.hub.test.asOwner(ADMIN_LINES), [
    {
      actor_id: bruno.id,
      actor_kind: 'MEMBER',
      subject_person_id: davi.id,
      detail: { role: 'developer' },
    },
    {
      actor_id: bruno.id,
      actor_kind: 'SELF',
      subject_person_id: bruno.id,
      detail: { role: 'member' },
    },
  ])
})

test('papel salvo de uma tela antiga, por dono, administrador ou Central: 412, o papel fica e nada vai para o registro', async (t) => {
  const w = await world(t)
  const { ana, bruno, central, davi } = w.people
  assert.equal((await changeSeen(w, ana, davi, 'developer')).statusCode, 200)
  for (const actor of [ana, bruno, central]) {
    const stale = await change(w, actor, davi, 'admin', 'member')
    assert.deepEqual([stale.statusCode, codeOf(stale)], [412, 'WRITE_STALE'], actor.id)
  }
  assert.equal(await roleOf(w, davi), 'developer')
  assert.equal((await w.hub.test.asOwner(ADMIN_LINES)).length, 1)
})

test('uma troca feita por fora enquanto a do Hub espera não é sobrescrita: 412', async (t) => {
  const w = await world(t)
  const { ana, davi } = w.people
  const answered = await withOwnerLock(
    w.hub.test,
    "update auth.member set role = 'developer' where company_id = $1 and user_id = $2",
    [w.companyId, davi.id],
    async (release) => {
      const changing = change(w, ana, davi, 'admin', 'member')
      await queued(w.hub.test, 1, changing)
      await release()
      return changing
    },
  )
  assert.deepEqual([answered.statusCode, codeOf(answered)], [412, 'WRITE_STALE'], answered.body)
  assert.equal(await roleOf(w, davi), 'developer')
})

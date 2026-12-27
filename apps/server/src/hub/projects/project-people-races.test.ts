import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, removeMemberOf } from '../../platform/identity/test-library.ts'
import { queued, withOwnerLock } from '../../testing/test-database.ts'
import { projectPeople } from './test-project-people.ts'

test('Dora tira Bia enquanto Rui tira Dora: as duas se ordenam na linha do Projeto, e a que perdeu recebe 404', async (t) => {
  const w = await projectPeople(t)
  assert.equal((await w.share(w.dora, w.bia)).statusCode, 204)
  const rows = 'select person_id from projects.project_member order by person_id'
  const [dora, rui] = await withOwnerLock(
    w.hub.test,
    'select id from projects.project where id = $1 for update',
    [w.projectId],
    async (release) => {
      const crossed = [w.unshare(w.dora, w.bia), w.unshare(w.rui, w.dora)]
      await queued(w.hub.test, 2)
      await release()
      return Promise.all(crossed)
    },
  )
  assert.equal(rui?.statusCode, 204, rui?.body)
  const left = (await w.hub.test.asOwner(rows)).map((row) => Object(row).person_id)
  if (dora?.statusCode === 204) {
    assert.deepEqual(left, [], 'Dora went first: Bia left, then Dora')
  } else {
    assert.equal(dora?.statusCode, 404, dora?.body)
    assert.deepEqual(left, [w.bia.id], 'Rui went first: Dora, taken out, takes no one out')
  }
})

test('Ana tira Bia da empresa enquanto Dora compartilha com ela: a saída vale, e Dora recebe 404', async (t) => {
  const w = await projectPeople(t)
  const [removed, shared] = await withOwnerLock(
    w.hub.test,
    'select 1 from auth.member where company_id = $1 and user_id = $2 for update',
    [w.companyId, w.bia.id],
    async (release) => {
      // S8. The removal queues first: the other order passes without the lock that `shareWith` takes.
      const removing = removeMemberOf(w.hub, w.ana, w.companyId, w.bia.id)
      await queued(w.hub.test, 1, removing)
      const sharing = w.share(w.dora, w.bia)
      await queued(w.hub.test, 2, sharing)
      await release()
      return Promise.all([removing, sharing])
    },
  )
  assert.equal(removed.statusCode, 200, removed.body)
  assert.deepEqual([shared.statusCode, codeOf(shared)], [404, 'NOT_FOUND'], shared.body)
  const rows = await w.hub.test.asOwner('select person_id from projects.project_member')
  assert.deepEqual(rows, [{ person_id: w.dora.id }])
})

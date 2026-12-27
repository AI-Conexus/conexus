// Defect: a proposal or an approval made over a version that is no longer the newest one is
// accepted, and the other person's change is lost without a word (card #2379).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, memberOn } from '../../../platform/identity/test-library.ts'
import { queued, withOwnerLock } from '../../../testing/test-database.ts'
import { BRUNO, post } from '../../../testing/test-hub.ts'
import { OF_NOTAS, treatmentOn } from './test-treatment.ts'

const APPROVED = `select number from treatment.version where approved_at is not null`

function proposal(basedOn: number, description: string) {
  return { sql: OF_NOTAS, description, tests: [], basedOn }
}

test('duas propostas soltas juntas sobre a versão 1: uma vira a 2, a outra 412, e a descrição é a da primeira', async (t) => {
  const on = await treatmentOn(t)
  const bruno = await memberOn(on.hub, on.companyId, BRUNO, 'admin')
  const { id } = await on.proposed(OF_NOTAS)
  const url = `${on.models}/${id}/versions`
  const answers = await withOwnerLock(
    on.hub.test,
    'lock table treatment.version in access exclusive mode',
    [],
    async (release) => {
      const sent = Promise.all([
        post(on.hub, on.ana, url, proposal(1, 'de Ana')),
        post(on.hub, bruno, url, proposal(1, 'de Bruno')),
      ])
      await queued(on.hub.test, 2, sent)
      await release()
      return sent
    },
  )
  const [ofAna, ofBruno] = answers
  assert.deepEqual(answers.map((each) => each.statusCode).toSorted(), [201, 412])
  const [winner, refused] = ofAna.statusCode === 201 ? ['de Ana', ofBruno] : ['de Bruno', ofAna]
  assert.equal(codeOf(refused), 'WRITE_STALE')
  const view = await on.read(id)
  assert.deepEqual(
    [view.description, view.versions.map((version) => version.number)],
    [winner, [2, 1]],
  )

  // A browser still running the previous screen sends no `basedOn`.
  const old = await post(on.hub, on.ana, url, { sql: OF_NOTAS, description: 'antiga', tests: [] })
  assert.equal(old.statusCode, 400, old.body)
  assert.deepEqual(await on.saved(), [{ models: 1, versions: 2, runs: 0 }])
})

test('aprovar enquanto outra proposta é gravada: a aprovação espera e recebe 412', async (t) => {
  const on = await treatmentOn(t)
  const bruno = await memberOn(on.hub, on.companyId, BRUNO, 'admin')
  const { id, version } = await on.proposed(OF_NOTAS)
  await withOwnerLock(
    on.hub.test,
    'lock table treatment.version in share mode',
    [],
    async (release) => {
      const proposed = post(on.hub, bruno, `${on.models}/${id}/versions`, proposal(1, 'Outra'))
      await queued(on.hub.test, 1, proposed)
      const approved = on.approve(id, 1, version.hash)
      await queued(on.hub.test, 2, approved)
      await release()
      const [added, refused] = await Promise.all([proposed, approved])
      assert.equal(added.statusCode, 201, added.body)
      assert.deepEqual([refused.statusCode, codeOf(refused)], [412, 'WRITE_STALE'])
    },
  )
  assert.deepEqual(await on.rows(APPROVED), [])
})

test('uma versão antiga de SQL igual ao da proposta não é aprovada no lugar dela', async (t) => {
  const on = await treatmentOn(t)
  const { id, version } = await on.proposed(OF_NOTAS)
  const newest = await on.changed(id, OF_NOTAS)
  assert.equal(newest.hash, version.hash)
  const refused = await on.approve(id, 1, version.hash)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [412, 'WRITE_STALE'])
  assert.deepEqual(await on.rows(APPROVED), [])
  await on.approved(id, newest)
  assert.deepEqual(await on.rows(APPROVED), [{ number: 2 }])
})

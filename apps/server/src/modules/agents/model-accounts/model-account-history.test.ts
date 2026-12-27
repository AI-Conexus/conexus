import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  codeOf,
  companyOn,
  memberOn,
  plantCompany,
  removeMemberOf,
} from '../../../platform/identity/test-library.ts'
import { BRUNO, CARLA, call, personOn, post } from '../../../testing/test-hub.ts'

test('a company model account still names who linked it after membership ends', async (t) => {
  const { hub, ana, companyId } = await companyOn(t)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const accounts = `/api/companies/${companyId}/model-accounts`
  const linked = await post(hub, bruno, accounts, {
    owner: 'company',
    provider: 'anthropic',
    label: 'Team',
    key: 'sk-planted-model-account-test',
  })
  assert.equal(linked.statusCode, 201, linked.body)
  assert.equal(Object(linked.json()).account.linkedBy, BRUNO.name)
  const removed = await removeMemberOf(hub, ana, companyId, bruno.id)
  assert.equal(removed.statusCode, 200, removed.body)
  const outsider = await personOn(hub, CARLA)
  await plantCompany(hub.test, outsider.id, 'Another Company')
  for (const person of [bruno, outsider]) {
    const refused = await call(hub, person, 'GET', accounts)
    assert.equal(refused.statusCode, 404, refused.body)
    assert.equal(codeOf(refused), 'NOT_FOUND')
    assert.equal(refused.body.includes(BRUNO.name), false)
  }
  const read = await call(hub, ana, 'GET', accounts)
  assert.equal(read.statusCode, 200, read.body)
  assert.deepEqual(Object(read.json()).company, [Object(linked.json()).account])
})

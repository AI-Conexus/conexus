import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, memberOn, removeMemberOf } from '../../../platform/identity/test-library.ts'
import { ANA_OWNER, BRUNO, call, post } from '../../../testing/test-hub.ts'
import { EDU, networkCompany } from './test-network.ts'

function notFound(answer: Awaited<ReturnType<typeof call>>, name: string) {
  assert.equal(answer.statusCode, 404, answer.body)
  assert.equal(codeOf(answer), 'NOT_FOUND')
  assert.equal(answer.body.includes(name), false)
}

test('network domains still name the grantor after membership ends', async (t) => {
  const { hub, ana, bruno, carla, companyId, path } = await networkCompany(t)
  const added = await post(hub, bruno, path, { domain: 'api.example.test', reason: 'Catalog' })
  assert.equal(added.statusCode, 200, added.body)
  assert.equal(Object(added.json()).grantedBy, BRUNO.name)
  const removed = await removeMemberOf(hub, ana, companyId, bruno.id)
  assert.equal(removed.statusCode, 200, removed.body)
  notFound(await call(hub, bruno, 'GET', path), BRUNO.name)
  const read = await call(hub, carla, 'GET', path)
  assert.equal(read.statusCode, 200, read.body)
  assert.deepEqual(Object(read.json()).domains, [added.json()])
})

test('open network still names the owner who opened it after membership ends', async (t) => {
  const { hub, ana, bruno, companyId, openAllPath } = await networkCompany(t)
  const owner = await memberOn(hub, companyId, EDU, 'owner')
  const opened = await call(hub, ana, 'PUT', openAllPath)
  assert.equal(opened.statusCode, 200, opened.body)
  assert.equal(Object(opened.json()).openedBy, ANA_OWNER.name)
  const removed = await removeMemberOf(hub, owner, companyId, ana.id)
  assert.equal(removed.statusCode, 200, removed.body)
  notFound(await call(hub, ana, 'GET', openAllPath), ANA_OWNER.name)
  const read = await call(hub, bruno, 'GET', openAllPath)
  assert.equal(read.statusCode, 200, read.body)
  assert.deepEqual(read.json(), { open: opened.json() })
})

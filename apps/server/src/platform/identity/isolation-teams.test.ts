import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ANA_OWNER, BRUNO, call, hubOn, personOn } from '../../testing/test-hub.ts'
import { codeOf, memberOn, plantCompany } from './test-library.ts'
import { groupsOf, groupsSeenBy } from './test-teams.ts'

test('uma empresa não vê nem muda o grupo de outra', async (t) => {
  const hub = await hubOn(t)
  const ana = await personOn(hub, ANA_OWNER)
  const alfa = await plantCompany(hub.test, ana.id, 'Alfa')
  const bruno = await personOn(hub, BRUNO)
  const beta = await plantCompany(hub.test, bruno.id, 'Beta')
  const davi = await memberOn(hub, alfa, { name: 'Davi Costa', email: 'davi@x.test' }, 'member')
  const secret = await groupsOf(hub, beta).made(bruno, 'Diretoria')
  assert.equal((await groupsOf(hub, beta).add(bruno, secret, bruno.id)).statusCode, 200)

  // Ana names Beta's group inside her own company.
  const mine = groupsOf(hub, alfa)
  for (const answer of [
    await mine.rename(ana, secret, 'Tomada'),
    await mine.remove(ana, secret),
    await mine.add(ana, secret, davi.id),
    await mine.take(ana, secret, davi.id),
  ]) {
    assert.deepEqual([answer.statusCode, codeOf(answer)], [400, 'TEAM_NOT_FOUND'], answer.body)
  }
  // A person of the other company is no one to this one, whichever group is named.
  const theirs = await mine.take(ana, secret, bruno.id)
  assert.equal(theirs.statusCode, 400, theirs.body)
  assert.deepEqual(await groupsSeenBy(hub, ana, alfa), [])
  const peeked = await call(hub, ana, 'GET', `/api/companies/${beta}/teams`)
  assert.deepEqual([peeked.statusCode, codeOf(peeked)], [404, 'NOT_FOUND'])
  assert.deepEqual(await groupsSeenBy(hub, bruno, beta), [['Diretoria', ['Bruno Reis']]])
})

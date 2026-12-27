import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, plantCompany } from '../../platform/identity/test-library.ts'
import { groupsOf } from '../../platform/identity/test-teams.ts'
import { ANA_OWNER, BRUNO, hubOn, personOn } from '../../testing/test-hub.ts'
import { grantsOf, NO_LAKE } from './test-grants.ts'

test('uma empresa nunca lê nem muda acesso de outra, e não dá acesso a grupo ou pessoa de outra', async (t) => {
  const hub = await hubOn(t)
  const ana = await personOn(hub, ANA_OWNER)
  const alfa = await plantCompany(hub.test, ana.id, 'Alfa')
  const bruno = await personOn(hub, BRUNO)
  const beta = await plantCompany(hub.test, bruno.id, 'Beta')
  const diretoria = await groupsOf(hub, beta).made(bruno, 'Diretoria')
  const layer = { ...NO_LAKE, bronze: { kind: 'LAYER' } }
  const inBeta = grantsOf(hub, beta)
  assert.equal(
    (await inBeta.lake(bruno, { kind: 'TEAM', teamId: diretoria }, layer)).statusCode,
    204,
  )

  // Ana names Beta's group, and Bruno himself, inside her own company.
  const inAlfa = grantsOf(hub, alfa)
  for (const to of [
    { kind: 'TEAM', teamId: diretoria },
    { kind: 'PERSON', personId: bruno.id },
  ]) {
    const refused = await inAlfa.lake(ana, to, layer)
    assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'DATA_GRANT_TARGET_GONE'])
  }
  // Ana at Beta's address is no one there.
  for (const answer of [await inBeta.list(ana), await inBeta.lake(ana, { kind: 'COMPANY' }, layer)])
    assert.deepEqual([answer.statusCode, codeOf(answer)], [404, 'NOT_FOUND'])
  assert.deepEqual(Object((await inAlfa.list(ana)).json()).targets, [])
  assert.deepEqual(Object((await inBeta.list(bruno)).json()).targets, [
    { to: { kind: 'TEAM', teamId: diretoria }, connections: [], lake: layer },
  ])
})

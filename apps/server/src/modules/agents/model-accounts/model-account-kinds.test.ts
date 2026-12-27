import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { plantCompany } from '../../../platform/identity/test-library.ts'
import { ANA, BRUNO, call, hubWithMail, personOn } from '../../../testing/test-hub.ts'

test('só o operador muda os tipos; o dono dá 404; a chave sempre ligada; desligado mostra a conta e religar a devolve', async (t) => {
  const hub = await hubWithMail(t)
  const operator = await personOn(hub, ANA)
  const bruno = await personOn(hub, BRUNO)
  const companyId = await plantCompany(hub.test, bruno.id)
  const kinds = `/api/clients/${companyId}/account-kinds`
  const accounts = `/api/companies/${companyId}/model-accounts`
  assert.deepEqual((await call(hub, operator, 'GET', kinds)).json(), { kinds: [] })
  const accountId = randomUUID()
  await hub.test.asOwner(
    `insert into builder.model_account (id, company_id, person_id, kind, provider, label, position,
      state, sealed, key_id, hint, linked_by, linked_at, revision, attempt_key)
      values ($1, $2, null, 'claude_subscription', 'anthropic', 'Assinatura', 0, 'ready', '\\x00',
      'k1', null, $3, now(), 1, $4)`,
    [accountId, companyId, bruno.id, accountId],
  )
  async function kindOff() {
    const listed = Object((await call(hub, bruno, 'GET', accounts)).json())
    return listed.company.map(({ kindOff }: { kindOff: boolean }) => kindOff)
  }
  assert.deepEqual(await kindOff(), [true])
  function save(who: typeof operator, url: string, from: string[], to: string[]) {
    return call(hub, who, 'PUT', url, { from: { kinds: from }, set: { kinds: to } })
  }
  const set = await save(operator, kinds, [], ['openai_codex', 'claude_subscription'])
  assert.deepEqual(
    [set.statusCode, set.json()],
    [200, { kinds: ['claude_subscription', 'openai_codex'] }],
  )
  assert.deepEqual(Object((await call(hub, bruno, 'GET', accounts)).json()).kinds, [
    'claude_subscription',
    'openai_codex',
  ])
  assert.deepEqual(await kindOff(), [false])
  for (const answer of [
    await save(bruno, kinds, ['claude_subscription', 'openai_codex'], []),
    await call(hub, bruno, 'GET', kinds),
    await save(operator, `/api/clients/${'0'.repeat(32)}/account-kinds`, [], []),
  ])
    assert.equal(answer.statusCode, 404)
  assert.equal((await save(operator, kinds, [], ['api_key'])).statusCode, 400)
  const stale = await save(operator, kinds, [], ['claude_subscription'])
  assert.equal(stale.statusCode, 412)
  const both = ['claude_subscription', 'openai_codex']
  assert.deepEqual((await save(operator, kinds, both, ['openai_codex'])).json(), {
    kinds: ['openai_codex'],
  })
  assert.deepEqual(await kindOff(), [true])
  assert.equal((await hub.test.asOwner(`select id from builder.model_account`)).length, 1)
  const key = await call(hub, bruno, 'GET', accounts)
  assert.equal(key.statusCode, 200)
  await save(operator, kinds, ['openai_codex'], both)
  assert.deepEqual(await kindOff(), [false])
})

test('Assinatura ChatGPT vem desligada; o operador a liga e a desliga como os outros tipos', async (t) => {
  const hub = await hubWithMail(t)
  const operator = await personOn(hub, ANA)
  const bruno = await personOn(hub, BRUNO)
  const companyId = await plantCompany(hub.test, bruno.id)
  const kinds = `/api/clients/${companyId}/account-kinds`
  assert.deepEqual((await call(hub, operator, 'GET', kinds)).json(), { kinds: [] })
  const on = await call(hub, operator, 'PUT', kinds, {
    from: { kinds: [] },
    set: { kinds: ['openai_codex'] },
  })
  assert.deepEqual([on.statusCode, on.json()], [200, { kinds: ['openai_codex'] }])
  assert.deepEqual(
    Object((await call(hub, bruno, 'GET', `/api/companies/${companyId}/model-accounts`)).json())
      .kinds,
    ['openai_codex'],
  )
  const off = await call(hub, operator, 'PUT', kinds, {
    from: { kinds: ['openai_codex'] },
    set: { kinds: [] },
  })
  assert.deepEqual(off.json(), { kinds: [] })
})

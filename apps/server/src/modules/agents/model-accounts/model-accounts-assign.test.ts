import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf, companyOn, memberOn } from '../../../platform/identity/test-library.ts'
import { BRUNO, CARLA, call, id, post } from '../../../testing/test-hub.ts'

const KEY = 'sk-assign-key-for-tests-0001'
const DAVI = { name: 'Davi Souza', email: 'davi@example.test' }

test('dar uma conta da empresa a pessoas a tira da fila geral e cada uma tem a sua ordem; só dono e administrador', async (t) => {
  const { hub, ana, companyId } = await companyOn(t)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const carla = await memberOn(hub, companyId, CARLA, 'member')
  const davi = await memberOn(hub, companyId, DAVI, 'member')
  const accounts = `/api/companies/${companyId}/model-accounts`
  async function link(label: string, owner = 'company', who = ana) {
    const answer = await post(hub, who, accounts, { owner, provider: 'anthropic', label, key: KEY })
    return String(Object(answer.json()).account.id)
  }
  const [a, b, c] = [await link('A'), await link('B'), await link('C')]
  const carlas = await link('Da Carla', 'me', carla)
  function give(who: typeof ana, account: string, from: string[], to: string[]) {
    return call(hub, who, 'PUT', `${accounts}/${account}/assignees`, {
      from: { personIds: from },
      set: { personIds: to },
    })
  }
  const given = await give(bruno, c, [], [carla.id, davi.id])
  assert.equal(given.statusCode, 200)
  assert.deepEqual(Object(given.json()).account.assignees, [carla.id, davi.id].sort())
  // Ana's screen is from before Bruno's gift: saving it would give the account back to everyone.
  const stale = await give(ana, c, [], [ana.id])
  assert.deepEqual([stale.statusCode, codeOf(stale)], [412, 'WRITE_STALE'])
  assert.equal((await give(ana, c, [], [carla.id, davi.id])).statusCode, 200, 'it already is')
  const repeated = await give(bruno, c, [carla.id, davi.id], [carla.id, carla.id])
  assert.equal(repeated.statusCode, 400)
  await give(ana, a, [], [davi.id])
  async function orderOf(who: typeof ana) {
    const listed = Object((await call(hub, who, 'GET', accounts)).json())
    return listed.order.find(({ provider }: { provider: string }) => provider === 'anthropic')
      .accounts
  }
  assert.deepEqual(await orderOf(carla), [carlas, c, b])
  assert.deepEqual(await orderOf(davi), [a, c, b])
  assert.deepEqual(await orderOf(bruno), [b])
  for (const answer of [await give(carla, b, [], [carla.id]), await give(ana, b, [], [id()])])
    assert.equal(answer.statusCode, 404)
  // Carla's own account answers Ana as a removed one does, so it says nothing of it (S10).
  assert.equal((await give(ana, carlas, [], [])).statusCode, 412)
  const own = await link('Da Ana', 'me')
  const personal = await give(ana, own, [], [bruno.id])
  assert.deepEqual([personal.statusCode, codeOf(personal)], [422, 'MODEL_ACCOUNT_PERSONAL'])
  // With no one left it is for everyone again (founder, C1).
  await hub.test.asOwner(`delete from auth.member where user_id = $1`, [davi.id])
  assert.deepEqual(await orderOf(bruno), [a, b])
  // Davi left the company and the list with him: what Ana saw before that is stale.
  assert.equal((await give(ana, c, [carla.id, davi.id], [])).statusCode, 412)
  assert.equal((await give(ana, c, [carla.id], [])).statusCode, 200)
  assert.deepEqual(await orderOf(bruno), [a, b, c])
  // A gift or a rename over an account someone removed is a change, not an unknown address.
  assert.equal((await call(hub, bruno, 'DELETE', `${accounts}/${b}`)).statusCode, 204)
  for (const answer of [
    await give(ana, b, [], [bruno.id]),
    await call(hub, ana, 'PATCH', `${accounts}/${b}`, {
      from: { label: 'Time B' },
      set: { label: 'Outro' },
    }),
  ])
    assert.deepEqual([answer.statusCode, codeOf(answer)], [412, 'WRITE_STALE'])
})

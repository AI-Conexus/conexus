import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { codeOf, companyOn, memberOn } from '../../../platform/identity/test-library.ts'
import { BRUNO, call, post } from '../../../testing/test-hub.ts'
import { patch } from './test-defaults.ts'

const KEY = 'sk-order-key-for-tests-0001'

/** Ana owns the company and Bruno administers it; its Anthropic queue holds A, B and C. */
async function queue(t: TestContext) {
  const { hub, ana, companyId } = await companyOn(t)
  const bruno = await memberOn(hub, companyId, BRUNO, 'admin')
  const accounts = `/api/companies/${companyId}/model-accounts`
  async function link(label: string, provider = 'anthropic', owner = 'company') {
    const answer = await post(hub, ana, accounts, { owner, provider, label, key: KEY })
    assert.equal(answer.statusCode, 201)
    return String(Object(answer.json()).account.id)
  }
  async function orderOf() {
    const listed = Object((await call(hub, ana, 'GET', accounts)).json())
    return listed.order.find(({ provider }: { provider: string }) => provider === 'anthropic')
      .accounts
  }
  const ids: [string, string, string] = [await link('A'), await link('B'), await link('C')]
  function url(owner: string) {
    return `/api/companies/${companyId}/model-account-orders/${owner}/anthropic`
  }
  function order(who: typeof ana, owner: string, from: string[], to: string[]) {
    return call(hub, who, 'PUT', url(owner), { from: { ids: from }, set: { ids: to } })
  }
  return { hub, ana, bruno, link, orderOf, ids, url, accounts, order }
}

test('ordenar uma fila sobre a ordem vista grava; visto velho dá 412; o que não é a fila dá 400', async (t) => {
  const { ana, bruno, link, ids, order } = await queue(t)
  const [a, b, c] = ids
  const openai = await link('O', 'openai')
  const ordered = await order(bruno, 'company', [a, b, c], [c, a, b])
  assert.equal(ordered.statusCode, 200)
  assert.deepEqual(
    Object(ordered.json()).accounts.map(({ id, position }: { id: string; position: number }) => [
      id,
      position,
    ]),
    [
      [c, 0],
      [a, 1],
      [b, 2],
    ],
  )
  const stale = await order(ana, 'company', [a, b, c], [b, a, c])
  assert.deepEqual([stale.statusCode, codeOf(stale)], [412, 'WRITE_STALE'])
  assert.equal((await order(ana, 'company', [a, b, c], [c, a, b])).statusCode, 200, 'it already is')
  for (const sent of [[c, a], [c, a, b, b], [c, a, b, openai], [c, a, randomUUID()], []]) {
    const wrong = await order(ana, 'company', [c, a, b], sent)
    assert.deepEqual(
      [wrong.statusCode, codeOf(wrong)],
      [400, 'REQUEST_MALFORMED'],
      JSON.stringify(sent),
    )
  }
  const added = await link('D')
  const late = await order(ana, 'company', [c, a, b], [a, b, c])
  assert.deepEqual([late.statusCode, codeOf(late)], [412, 'WRITE_STALE'], added)
})

test('duas ordens da mesma leitura juntas: uma vence inteira; a conta nova vai depois dela; cada um ordena só a sua fila', async (t) => {
  const { ana, bruno, link, orderOf, ids, order } = await queue(t)
  const [a, b, c] = ids
  const wanted = [
    [c, b, a],
    [b, c, a],
  ]
  const answers = await Promise.all([
    order(ana, 'company', [a, b, c], [c, b, a]),
    order(bruno, 'company', [a, b, c], [b, c, a]),
  ])
  const statuses = answers.map((one) => one.statusCode)
  assert.deepEqual(statuses.toSorted(), [200, 412])
  const won = await orderOf()
  assert.deepEqual(wanted[statuses.indexOf(200)], won)
  const d = await link('D')
  const mine = await link('Minha', 'anthropic', 'me')
  assert.equal((await order(ana, 'me', [mine], [mine])).statusCode, 200)
  assert.equal(codeOf(await order(bruno, 'me', [], [mine])), 'REQUEST_MALFORMED')
  assert.deepEqual(await orderOf(), [mine, ...won, d])
})

test('a ordem listada deixa de fora a conta pausada ou recusada, como a fila', async (t) => {
  const { hub, ana, orderOf, ids, accounts } = await queue(t)
  const [a, b, c] = ids
  const paused = await patch(hub, ana, `${accounts}/${b}`, {
    from: { state: 'ready' },
    set: { state: 'paused' },
  })
  assert.equal(paused.statusCode, 200)
  assert.deepEqual(await orderOf(), [a, c])
  await hub.test.asOwner(`update builder.model_account set state = 'refused' where id = $1`, [c])
  assert.deepEqual(await orderOf(), [a])
})

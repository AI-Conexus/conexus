import assert from 'node:assert/strict'
import { test } from 'node:test'
import { call } from '../../hub/identity/test-hub.ts'
import { company, connect } from './test-defaults.ts'

const SONNET_NEW = 'anthropic/claude-sonnet-5-5'
const SONNET_OLD = 'anthropic/claude-sonnet-4-6'

/** The models the company picker offers in a read of the accounts. */
function offered(read: { choices: { company: { models: { id: string }[] }[] } }): string[] {
  return read.choices.company.flatMap((one) => one.models.map((model) => model.id))
}

test('as contas ligadas antes de a lista ser lida têm a lista lida na partida; uma leitura que falha as deixa como estavam', async (t) => {
  const { hub, ana, accounts } = await company(t)
  await hub.test.asOwner(`delete from builder.model_account`)
  await connect(hub, ana, accounts, 'anthropic', 'company', ['claude-sonnet-5-5'])
  await hub.test.asOwner(`update builder.model_account set served_models = null, served_at = null`)
  const before = Object((await call(hub, ana, 'GET', accounts)).json())
  assert.ok(offered(before).includes(SONNET_OLD))
  assert.equal(await hub.readUnserved(), 1)
  const after = Object((await call(hub, ana, 'GET', accounts)).json())
  assert.deepEqual(offered(after), [SONNET_NEW])
  // A list the provider refuses to give leaves the account unread, to be tried at the next start.
  hub.test.lists.served.clear()
  await hub.test.asOwner(`update builder.model_account set served_models = null, served_at = null`)
  assert.equal(await hub.readUnserved(), 1)
  const [row] = await hub.test.asOwner(`select served_models from builder.model_account`)
  assert.equal(Object(row).served_models, null)
  assert.ok(offered(Object((await call(hub, ana, 'GET', accounts)).json())).includes(SONNET_OLD))
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, LabCurrent, PersonId } from '@conexus/contracts'
import { plantCompany } from '../../../../platform/identity/test-library.ts'
import { plantAnthropic } from '../../../../testing/test-anthropic.ts'
import { ANA, hubOn, personOn, post } from '../../../../testing/test-hub.ts'

test("the current version and the models of the company's own accounts, never the person's", async (t) => {
  plantAnthropic(t, () => ({ kind: 'text', text: 'ok' }))
  const hub = await hubOn(t)
  const operator = await personOn(hub, ANA)
  const owner = await personOn(hub, { name: 'Davi Souza', email: 'davi@example.test' })
  const companyId = CompanyId.parse(await plantCompany(hub.test, owner.id))
  Object.assign(hub.config, { lab: { companyId, personId: PersonId.parse(owner.id) } })
  async function current() {
    const response = await hub.app.inject({
      method: 'GET',
      url: '/api/lab/current',
      headers: { cookie: operator.cookie },
    })
    assert.equal(response.statusCode, 200, response.body)
    return LabCurrent.parse(response.json())
  }
  async function link(account: 'company' | 'me') {
    const linked = await post(hub, owner, `/api/companies/${companyId}/model-accounts`, {
      owner: account,
      provider: 'anthropic',
      label: account,
      key: `sk-ant-${account}-key-0001`,
    })
    assert.equal(linked.statusCode, 201, linked.body)
  }
  await link('me')
  const before = await current()
  assert.deepEqual(before.providers, [])
  assert.equal(before.model, 'anthropic/claude-sonnet-5-5')
  assert.match(before.instructions, /Never state a figure you did not read/)
  await link('company')
  const [anthropic] = (await current()).providers
  assert.equal(anthropic?.id, 'anthropic')
  assert.ok(anthropic?.models.some((model) => model.id === before.model))
})

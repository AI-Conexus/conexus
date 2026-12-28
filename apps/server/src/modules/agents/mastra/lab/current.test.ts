import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CompanyId, LabCurrent, PersonId } from '@conexus/contracts'
import { plantCompany } from '../../../../platform/identity/test-library.ts'
import { plantAnthropic } from '../../../../testing/test-anthropic.ts'
import { silent } from '../../../../testing/test-database.ts'
import type { Hub, Person } from '../../../../testing/test-hub.ts'
import { ANA, hubOn, personOn, post, problem } from '../../../../testing/test-hub.ts'
import { createLabMastra, labQuestions } from '../index.ts'

function get(hub: Hub, url: string, person?: Person) {
  return hub.app.inject({
    method: 'GET',
    url,
    headers: person ? { cookie: person.cookie } : {},
  })
}

async function setup(t: TestContext) {
  const hub = await hubOn(t)
  const operator = await personOn(hub, ANA)
  const owner = await personOn(hub, { name: 'Davi Souza', email: 'davi@example.test' })
  const companyId = CompanyId.parse(await plantCompany(hub.test, owner.id))
  return { hub, operator, owner, companyId }
}

test('only the operator reads the current version, and is told when no company is configured', async (t) => {
  const { hub, operator, owner } = await setup(t)
  for (const [person, status, code] of [
    [undefined, 401, 'SESSION_REQUIRED'],
    [owner, 404, 'NOT_FOUND'],
    [operator, 409, 'LAB_NOT_CONFIGURED'],
  ] as const) {
    const response = await get(hub, '/api/lab/current', person)
    assert.deepEqual([response.statusCode, problem(response).code], [status, code])
  }
})

test("the current version and the models of the company's own accounts, never the person's", async (t) => {
  plantAnthropic(t, () => ({ kind: 'text', text: 'ok' }))
  const { hub, operator, owner, companyId } = await setup(t)
  Object.assign(hub.config, { lab: { companyId, personId: PersonId.parse(owner.id) } })
  async function current() {
    const response = await get(hub, '/api/lab/current', operator)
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

test('the list the screen reads says what each comparison changed', async (t) => {
  const { hub, operator } = await setup(t)
  await hub.lab.seed()
  const id = '0b6c1a52-7c1f-4a7e-9a55-000000000001'
  const set = await labQuestions()
  const dataset = await createLabMastra(hub.test.mastraPool, silent).datasets.get({ id: set.id })
  await dataset.createExperiment({
    id: `${id}.current`,
    grouping: { comparisonId: id },
    metadata: { lab: { draft: { instructions: 'Changed.' } } },
  })
  const listed = await get(hub, '/api/lab/mastra/experiments', operator)
  assert.equal(listed.statusCode, 200, listed.body)
  const [experiment] = Object(listed.json()).experiments
  assert.deepEqual(experiment.metadata.lab.draft, { instructions: 'Changed.' })
  assert.equal(experiment.comparisonId, id)
})

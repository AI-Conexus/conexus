import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CompanyId, ModelId, PersonId } from '@conexus/contracts'
import { judgeFingerprint } from '@conexus/evals'
import { MastraLanguageModelV2Mock } from '@mastra/core/test-utils/llm-mock'
import { plantCompany } from '../../../../platform/identity/test-library.ts'
import { plantAnthropic } from '../../../../testing/test-anthropic.ts'
import { ANA_OWNER, hubWithLog, personOn, post } from '../../../../testing/test-hub.ts'
import type { QueueDeps } from '../../model-accounts/index.ts'
import { labCalibration, labDataAgent, labModels } from '../index.ts'

const MODEL = ModelId.parse('anthropic/claude-sonnet-4-6')

async function setup(t: TestContext) {
  plantAnthropic(t, () => ({ kind: 'text', text: 'ok' }))
  const hub = await hubWithLog(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = CompanyId.parse(await plantCompany(hub.test, ana.id))
  const deps: QueueDeps = {
    database: hub.test.database,
    identity: hub.identity,
    sealKeys: hub.config.sealKeys,
    log: { info: () => undefined, error: () => undefined },
  }
  async function link(owner: 'company' | 'me') {
    const linked = await post(hub, ana, `/api/companies/${companyId}/model-accounts`, {
      owner,
      provider: 'anthropic',
      label: owner,
      key: `sk-ant-${owner}-key-0001`,
    })
    assert.equal(linked.statusCode, 201, linked.body)
  }
  return { deps, who: { companyId, personId: PersonId.parse(ana.id) }, link }
}

function noAccount(error: unknown) {
  return Object(error).code === 'LAB_NO_MODEL_ACCOUNT'
}

test("the model is served by the company's account only, never the person's own", async (t) => {
  const on = await setup(t)
  await assert.rejects(labModels(on.deps, on.who, MODEL), noAccount)
  await on.link('me')
  await assert.rejects(labModels(on.deps, on.who, MODEL), noAccount)
  await on.link('company')
  const served = await labModels(on.deps, on.who, MODEL)
  assert.equal(served.length, 1)
})

test("a calibration judges with the company's account, under the name the gate looks for", async (t) => {
  const on = await setup(t)
  await assert.rejects(labCalibration(on.deps, on.who), noAccount)
  await on.link('company')
  const arms = await labCalibration(on.deps, on.who)
  assert.equal(judgeFingerprint(arms.model), judgeFingerprint())
  assert.ok(arms.perCallUsd > 0 && arms.perCallUsd < 0.05)
})

test('the data agent takes the draft instructions, and the current ones without a draft', async () => {
  const lake = {
    describe: async () => ({ kind: 'CATALOG_UNAVAILABLE' }) as const,
    read: async () => ({ kind: 'LAKE_NOT_READY' }) as const,
  }
  const model = [{ id: 'm', maxRetries: 0, model: new MastraLanguageModelV2Mock({}) }]
  const current = labDataAgent({ lake, model })
  const draft = labDataAgent({ lake, model, instructions: 'only this' })
  assert.match(String(await current.getInstructions()), /Never state a figure you did not read/)
  assert.match(String(await draft.getInstructions()), /^only this\nFor why.*up to 200 words/)
  assert.match(String(await current.getInstructions()), /up to 200 words/)
  assert.deepEqual(Object.keys(await current.listTools()).sort(), ['data_describe', 'data_read'])
})

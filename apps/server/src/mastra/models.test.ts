import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, PersonId } from '@conexus/hub-api'
import { RequestContext } from '@mastra/core/request-context'
import { company, connect, queueDeps } from '../harness/model-accounts/test-defaults.ts'
import { resourceIdOf } from '../hub/conversations/public.ts'
import { call } from '../hub/identity/test-hub.ts'
import { AUTO, FOLLOW, hubModels } from './index.ts'

const SONNET = 'anthropic/claude-sonnet-4-6'
const STARTER = 'anthropic/claude-sonnet-5-5'
const HAIKU = 'anthropic/claude-haiku-5-5'
const GPT = 'openai/gpt-5.6-luna'

async function modelsOf(t: Parameters<typeof company>[0]) {
  const setup = await company(t)
  const { hub, ana, companyId } = setup
  const resourceId = resourceIdOf({
    companyId: CompanyId.parse(companyId),
    projectId: null,
    personId: PersonId.parse(ana.id),
  })
  return { ...setup, resourceId, models: hubModels(queueDeps(hub)) }
}

test('defaultFor: o padrão da pessoa, o da empresa, o modelo inicial, e rejeita sem conta (T8)', async (t) => {
  const { hub, ana, base, mine, resourceId, models } = await modelsOf(t)
  function defaultFor() {
    return models.defaultFor({ resource: resourceId, session: 'sessao' })
  }
  assert.equal(await defaultFor(), SONNET)
  const own = { model: HAIKU, effort: 'off' }
  assert.equal((await call(hub, ana, 'PUT', mine, own)).statusCode, 200)
  assert.equal(await defaultFor(), HAIKU)
  // A person's default whose provider has no account is skipped.
  await hub.test.asOwner(`update builder.person_model_default set model = $1`, [GPT])
  assert.equal(await defaultFor(), SONNET)
  await hub.test.asOwner(`delete from builder.company_model`)
  assert.equal(await defaultFor(), STARTER)
  void base
  await hub.test.asOwner(`delete from builder.model_account`)
  await assert.rejects(defaultFor(), { code: 'MODEL_NO_ACCOUNT' })
})

test('memoryFor devolve o id da empresa, AUTO ou FOLLOW; resolve de FOLLOW e AUTO segue a conversa (T11)', async (t) => {
  const { hub, ana, companyId, accounts, mine, resourceId, models } = await modelsOf(t)
  await connect(hub, ana, accounts, 'openai')
  async function chose(observer: string | null, reflector: string | null) {
    await hub.test.asOwner(`delete from builder.observational_memory_models`)
    await hub.test.asOwner(
      `insert into builder.observational_memory_models (company_id, observer, reflector) values ($1, $2, $3)`,
      [companyId, observer, reflector],
    )
    return models.memoryFor({ resource: resourceId })
  }
  assert.deepEqual(await chose(GPT, 'auto'), { observer: GPT, reflector: AUTO })
  assert.deepEqual(await chose(null, HAIKU), { observer: FOLLOW, reflector: HAIKU })
  await hub.test.asOwner(`delete from builder.model_account where provider = 'openai'`)
  assert.deepEqual(await chose(GPT, null), { observer: FOLLOW, reflector: FOLLOW })

  async function idsOf(asked: string, requestContext: RequestContext) {
    const entries = await models.resolve(asked, { resource: resourceId, requestContext })
    return entries.map((entry) => String(entry.id).split(':')[0])
  }
  const inConversation = new RequestContext()
  inConversation.set('controller', { session: { modelId: SONNET } })
  assert.deepEqual(await idsOf(FOLLOW, inConversation), [SONNET])
  assert.deepEqual(await idsOf(AUTO, inConversation), [HAIKU])
  assert.deepEqual(await idsOf(SONNET, new RequestContext()), [SONNET])
  assert.equal((await call(hub, ana, 'PUT', mine, { model: HAIKU, effort: 'off' })).statusCode, 200)
  assert.deepEqual(await idsOf(FOLLOW, new RequestContext()), [HAIKU])
})

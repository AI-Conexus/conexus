import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { CompanyId, ModelId, PersonId } from '@conexus/contracts'
import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { RequestContext } from '@mastra/core/request-context'
import { plantCompany } from '../../../platform/identity/test-library.ts'
import type { Reply, Sent } from '../../../testing/test-anthropic.ts'
import { plantAnthropic } from '../../../testing/test-anthropic.ts'
import { ANA_OWNER, call, hubWithLog, personOn, post } from '../../../testing/test-hub.ts'
import type { QueueDeps } from './index.ts'
import { accountModels } from './index.ts'

const MODEL = ModelId.parse('anthropic/claude-sonnet-4-6')
const KEY_A = 'sk-ant-account-a-0001'
const KEY_B = 'sk-ant-account-b-0002'
const LIMIT: Reply = { kind: 'refuse', status: 429, headers: { 'retry-after': '120' } }
const TEXT_B: Reply = { kind: 'text', text: 'Resposta de B' }

/** A Hub with a company, Anthropic's double and the Hub's own queue doors; `answer` is the provider's reply per call. */
async function setup(t: TestContext, answer: (sent: Sent) => Reply) {
  const anthropic = plantAnthropic(t, answer)
  const hub = await hubWithLog(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = CompanyId.parse(await plantCompany(hub.test, ana.id))
  const accounts = `/api/companies/${companyId}/model-accounts`
  const log = {
    info: (fields: Record<string, unknown>, message: string) => hub.lines.push({ fields, message }),
    error: (fields: Record<string, unknown>, message: string) =>
      hub.lines.push({ fields, message }),
  }
  const deps: QueueDeps = {
    database: hub.test.database,
    identity: hub.identity,
    sealKeys: hub.config.sealKeys,
    log,
  }
  const owner = { companyId, personId: PersonId.parse(ana.id) }
  async function key(label: string, secret: string) {
    const linked = await post(hub, ana, accounts, {
      owner: 'company',
      provider: 'anthropic',
      label,
      key: secret,
    })
    assert.equal(linked.statusCode, 201, linked.body)
    return String(Object(linked.json()).account.id)
  }
  async function subscription(label: string, tokens: { expiresIn: number }) {
    await hub.test.asOwner(
      `insert into builder.company_account_kind (company_id, kind) values ($1, 'claude_subscription') on conflict do nothing`,
      [companyId],
    )
    anthropic.refresh = () => ({
      status: 200,
      tokens: { access: `sk-ant-oat-${label}`, refresh: `sk-ant-ort-${label}`, ...tokens },
    })
    const signIns = `/api/companies/${companyId}/model-account-sign-ins`
    const started = Object(
      (
        await post(hub, ana, signIns, { owner: 'company', kind: 'claude_subscription', label })
      ).json(),
    )
    const state = String(new URL(started.url).searchParams.get('state'))
    const linked = await post(hub, ana, `${signIns}/${started.signInId}`, {
      code: `code-${label}#${state}`,
    })
    assert.equal(linked.statusCode, 201, linked.body)
    return String(Object(linked.json()).account.id)
  }
  async function turn() {
    const requestContext = new RequestContext()
    const agent = new Agent({
      id: 'conta',
      name: 'conta',
      instructions: 'Responda.',
      errorProcessorDefaults: false,
      model: () => accountModels(deps, owner, MODEL),
    })
    new Mastra({ agents: { conta: agent }, logger: false })
    const result = await agent.generate('oi', { requestContext })
    return { result, requestContext }
  }
  async function row(id: string) {
    const [found] = await hub.test.asOwner(
      `select state, limited_until, limit_reason from builder.model_account where id = $1`,
      [id],
    )
    return Object(found)
  }
  return { hub, ana, deps, owner, anthropic, key, subscription, turn, row }
}

test('accountModels recusa o que não dá conta, e nada chega ao provedor (T9)', async (t) => {
  const { deps, owner, anthropic, key, hub } = await setup(t, () => TEXT_B)
  const first = await key('A', KEY_A)
  function refused(model: string) {
    return accountModels(deps, owner, ModelId.parse(model))
  }
  await assert.rejects(refused('anthropic/claude-sonnet-1'), { code: 'MODEL_UNKNOWN' })
  await assert.rejects(refused('openai/gpt-5.6-luna'), { code: 'MODEL_NO_ACCOUNT' })
  await hub.test.asOwner(
    `update builder.model_account set limited_until = now() + interval '1 hour', limit_reason = 'rate' where id = $1`,
    [first],
  )
  await assert.rejects(accountModels(deps, owner, MODEL), { code: 'MODEL_ACCOUNTS_LIMITED' })
  await hub.test.asOwner(`delete from builder.model_account`)
  await assert.rejects(accountModels(deps, owner, MODEL), { code: 'MODEL_NO_ACCOUNT' })
  assert.deepEqual(anthropic.sent, [])
})

test('o rodízio: a conta no limite passa a vez à próxima, fica no limite até a hora do provedor e some da lista (T10a)', async (t) => {
  const { key, turn, row, deps, owner, anthropic } = await setup(t, (sent) =>
    sent.key === KEY_A ? LIMIT : TEXT_B,
  )
  const a = await key('A', KEY_A)
  const b = await key('B', KEY_B)
  const before = Date.now()
  const { result } = await turn()
  assert.equal(result.text, 'Resposta de B')
  assert.equal(anthropic.sent.filter((sent) => sent.key === KEY_A).length, 1)
  const marked = await row(a)
  assert.equal(marked.limit_reason, 'rate')
  const wait = Date.parse(marked.limited_until) - before
  assert.ok(wait > 100_000 && wait < 130_000, String(wait))
  assert.equal((await row(b)).limited_until, null)
  const next = await accountModels(deps, owner, MODEL)
  assert.deepEqual(
    next.map((entry) => entry.id),
    [`${MODEL}:${b}`],
  )
})

test('a conta que não é chamada não abre a credencial: a assinatura vencida, depois de quem serve, não renova (T10b)', async (t) => {
  const { key, subscription, turn, anthropic } = await setup(t, (sent) =>
    sent.key === KEY_A ? { kind: 'text', text: 'Resposta de A' } : LIMIT,
  )
  await key('A', KEY_A)
  await subscription('S', { expiresIn: 1 })
  const renewed = anthropic.refreshed.length
  const { result } = await turn()
  assert.equal(result.text, 'Resposta de A')
  assert.equal(anthropic.refreshed.length, renewed)
  assert.deepEqual(
    anthropic.sent.filter((sent) => sent.bearer !== null),
    [],
  )
})

const REFUSED: Reply = { kind: 'refuse', status: 401 }

test('401 recusa a conta de chave, e a seguinte serve o turno (T10c)', async (t) => {
  const { key, turn, row } = await setup(t, (sent) => (sent.key === KEY_A ? REFUSED : TEXT_B))
  const a = await key('A', KEY_A)
  await key('B', KEY_B)
  assert.equal((await turn()).result.text, 'Resposta de B')
  assert.equal((await row(a)).state, 'refused')
})

test('401 na assinatura renova o token uma vez e não marca a conta (T10c)', async (t) => {
  const { key, subscription, turn, row, anthropic } = await setup(t, (sent) =>
    sent.bearer === null ? TEXT_B : REFUSED,
  )
  const accepted = await subscription('S', { expiresIn: 3600 })
  await key('B', KEY_B)
  const renewed = anthropic.refreshed.length
  assert.equal((await turn()).result.text, 'Resposta de B')
  assert.equal(anthropic.refreshed.length, renewed + 1)
  assert.equal((await row(accepted)).state, 'ready')
})

test('401 na assinatura com a renovação recusada deixa a conta recusada (T10c)', async (t) => {
  const { key, subscription, turn, row, anthropic } = await setup(t, (sent) =>
    sent.bearer === null ? TEXT_B : REFUSED,
  )
  const refused = await subscription('S', { expiresIn: 3600 })
  await key('B', KEY_B)
  anthropic.refresh = () => ({ status: 400 })
  assert.equal((await turn()).result.text, 'Resposta de B')
  assert.equal((await row(refused)).state, 'refused')
})

for (const status of [408, 429]) {
  test(`a renovação que o fornecedor responde com ${status} não recusa a conta, e o turno falha como indisponível`, async (t) => {
    const { subscription, turn, row, anthropic } = await setup(t, () => TEXT_B)
    const account = await subscription('S', { expiresIn: 1 })
    anthropic.refresh = () => ({ status })
    // Mastra's router prints its own warning when a model does not open.
    t.mock.method(console, 'warn', () => undefined)
    await assert.rejects(turn(), /MODEL_ACCOUNT_UNAVAILABLE/)
    assert.equal((await row(account)).state, 'ready')
  })
}

test('nenhuma chave aparece no contexto da requisição, na resposta, no erro nem no log (T12)', async (t) => {
  const { key, turn, hub } = await setup(t, (sent) =>
    sent.key === KEY_A ? LIMIT : { kind: 'refuse', status: 401 },
  )
  await key('A', KEY_A)
  await key('B', KEY_B)
  const failed = await turn().then(
    () => undefined,
    (error: unknown) => error,
  )
  assert.ok(failed !== undefined, 'every account refused, so the turn fails')
  const seen = JSON.stringify([String(failed), Object(failed).cause, hub.lines])
  for (const secret of [KEY_A, KEY_B]) assert.equal(seen.includes(secret), false, secret)
  const ok = await setup(t, () => TEXT_B)
  await ok.key('A', KEY_A)
  const { result, requestContext } = await ok.turn()
  const everything = JSON.stringify([
    result,
    Object.fromEntries(requestContext.entries()),
    ok.hub.lines,
  ])
  assert.equal(everything.includes(KEY_A), false)
})

test('renomear a assinatura durante a renovação não joga fora o token renovado', async (t) => {
  const { hub, ana, owner, subscription, turn, anthropic } = await setup(t, () => TEXT_B)
  const account = await subscription('S', { expiresIn: 1 })
  const url = `/api/companies/${owner.companyId}/model-accounts/${account}`
  anthropic.refresh = async () => {
    const body = { from: { label: 'S' }, set: { label: 'Outro nome' } }
    assert.equal((await call(hub, ana, 'PATCH', url, body)).statusCode, 200)
    return { status: 200, tokens: { access: 'sk-ant-oat-2', refresh: 'sk-ant-ort-2' } }
  }
  const before = anthropic.refreshed.length
  await turn()
  await turn()
  assert.equal(anthropic.refreshed.length, before + 1, 'the renewed token was not stored')
})

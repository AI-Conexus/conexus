import type { ModelId, SubscriptionKind } from '@conexus/contracts'
import type { MastraLanguageModel, ModelWithRetries } from '@mastra/core/agent'
import type { GatewayLanguageModel, MastraModelGatewayInterface } from '@mastra/core/llm'
import { ModelRouterLanguageModel, ModelsDevGateway, parseModelString } from '@mastra/core/llm'
import type { LanguageModelMiddleware } from 'ai'
import { wrapLanguageModel } from 'ai'
import type { Credential } from '../../../infra/crypto/seal.ts'
import { memberScope } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'
import { accessOf, ENDS } from './access.ts'
import type { AccountRow } from './accounts.ts'
import { credentialOf, inOrder, usableInOrder } from './accounts.ts'
import { subscriptionModel } from './claude/models.ts'
import { refreshAnthropicTokens } from './claude/sign-in.ts'
import { callFailureOf } from './errors.ts'
import { CodexTokens, codexModel } from './openai/models.ts'
import { codexRenewal } from './openai/sign-in.ts'
import { isChoosable } from './providers.ts'
import type { Asker, QueueDeps } from './queue.ts'
import { markAccount, providerRows } from './queue.ts'
import { servesModel } from './served.ts'
import type { Renewal } from './subscription-store.ts'
import { subscriptionAccess } from './subscription-store.ts'

const GATEWAY = 'conexus'
const registry = new ModelsDevGateway()

type Account = { deps: QueueDeps; owner: Asker; row: AccountRow; modelId: ModelId }

const RENEWAL = {
  claude_subscription: refreshAnthropicTokens,
  openai_codex: codexRenewal,
} as const satisfies Record<SubscriptionKind, Renewal>

function tokensOf(
  { deps, owner, row }: Account,
  kind: SubscriptionKind,
  credential: Credential,
  force = false,
) {
  const account = { ...row, kind, companyId: owner.companyId, credential }
  return subscriptionAccess({ ...deps, scope: memberScope(owner) }, account, RENEWAL[kind], force)
}

/** The account's model with its credential opened now, in the transaction that admits the person (security S32). */
async function open(account: Account): Promise<GatewayLanguageModel> {
  const { deps, owner, row, modelId } = account
  const { modelId: name } = parseModelString(modelId)
  const credential = await deps.identity.readAs(owner, 'useConversations', (tx) =>
    credentialOf(deps, tx, { ...row, companyId: owner.companyId }),
  )
  switch (row.kind) {
    case 'claude_subscription': {
      const { access } = await tokensOf(account, row.kind, credential)
      return subscriptionModel(name, access)
    }
    case 'openai_codex':
      return codexModel(name, CodexTokens.parse(await tokensOf(account, row.kind, credential)))
    case 'api_key':
      return registry.resolveLanguageModel({
        providerId: row.provider,
        modelId: name,
        apiKey: credential.reveal(),
      })
    default:
      return row.kind satisfies never
  }
}

/**
 * What the provider's refusal says about the account (study D3, N6), kept on it. A subscription's
 * first refusal renews its token instead, and its next turn runs on the new one; a refused renewal
 * marks the account itself.
 */
async function markFailure(account: Account, error: unknown): Promise<void> {
  const { deps, owner, row } = account
  const failure = callFailureOf(error)
  if (failure.kind === 'unknown') return
  if (failure.kind === 'refused' && row.kind !== 'api_key') {
    const credential = await deps.identity.readAs(owner, 'useConversations', (tx) =>
      credentialOf(deps, tx, { ...row, companyId: owner.companyId }),
    )
    await tokensOf(account, row.kind, credential, true)
    return
  }
  await markAccount(deps, owner, row.id, failure)
}

/** The provider's error, marked on the account and thrown again for `ModelWithRetries[]` to move on. */
function marking(account: Account): LanguageModelMiddleware {
  async function failed(error: unknown): Promise<never> {
    await markFailure(account, error).catch(() =>
      account.deps.log.error({ accountId: account.row.id }, 'MODEL_ACCOUNT_MARK_FAILED'),
    )
    throw error
  }
  return {
    specificationVersion: 'v3',
    wrapStream: async ({ doStream }) => {
      try {
        return await doStream()
      } catch (error) {
        return failed(error)
      }
    },
    wrapGenerate: async ({ doGenerate }) => {
      try {
        return await doGenerate()
      } catch (error) {
        return failed(error)
      }
    },
  }
}

/**
 * The model of one account, which opens its credential only when Mastra calls it: a router model
 * with a gateway of ours, as Mastra Code resolves a tenant's credential at the call
 * (`mastracode/sdk/src/agents/model.ts`). The agent resolves every entry's model before it tries
 * the first, so opening one here would open every account of the model on every turn.
 */
function accountModel(account: Account) {
  const gateway: MastraModelGatewayInterface = {
    id: GATEWAY,
    name: 'Conexus model accounts',
    fetchProviders: async () => ({}),
    buildUrl: () => undefined,
    getApiKey: async () => '',
    resolveAuth: () => ({ apiKey: 'account' }),
    resolveLanguageModel: async () => {
      const model = await open(account)
      if (model.specificationVersion !== 'v3') {
        throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'MODEL_SPECIFICATION' } })
      }
      return wrapLanguageModel({ model, middleware: marking(account) })
    },
  }
  return new ModelRouterLanguageModel({ id: `${GATEWAY}/${account.modelId}` }, [gateway])
}

/** One account's entry, its model built: the agent takes the list, a single call takes one. */
export type AccountModel = ModelWithRetries & { model: MastraLanguageModel }

/**
 * The accounts that serve `modelId` for the person, in their order, one entry each for the agent to
 * try in turn. An account in a limit or refused is not in the list. No credential is opened here.
 */
export async function accountModels(
  deps: QueueDeps,
  owner: Asker,
  modelId: ModelId,
  /** `company` leaves the person's own accounts out, so the company pays. */
  from: 'any' | 'company' = 'any',
): Promise<AccountModel[]> {
  const rows = await deps.identity.readAs(owner, 'useConversations', async (tx) => {
    if (!isChoosable(modelId)) throw new Failure('MODEL_UNKNOWN')
    const found = await providerRows(tx, owner, modelId)
    const context = found.context
    const rows = found.rows.filter((row) => from === 'any' || row.personId === null)
    const access = accessOf(inOrder(rows, context, owner.personId), context, modelId)
    if (access.kind !== 'usable') throw new Failure(ENDS[access.kind])
    return usableInOrder(rows, context, owner.personId).filter((row) => servesModel(row, modelId))
  })
  return rows.map((row) => ({
    id: `${modelId}:${row.id}`,
    maxRetries: 0,
    model: accountModel({ deps, owner, row, modelId }),
  }))
}

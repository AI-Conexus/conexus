import { z } from 'zod'
import { Effort, ModelId } from '../conversations/conversations.ts'
import { defineOperation } from '../core/operation.ts'
import { edit, setOf } from '../core/write.ts'
import { CAPACITY } from '../identity/capacity.ts'
import { CompanyId } from '../identity/companies.ts'
import { PersonId } from '../identity/identity.ts'
import { Defaults } from './model-defaults.ts'

export const ModelAccountId = z.uuid().brand('ModelAccountId')
export type ModelAccountId = z.infer<typeof ModelAccountId>

export const SignInId = z.uuid().brand('SignInId')
export type SignInId = z.infer<typeof SignInId>

/** Whose account: the company's, or the person's own in that company (decision 0049). */
export const Owner = z.enum(['company', 'me'])
export type Owner = z.infer<typeof Owner>

/** The kinds of account, as a tuple the Builder's table columns read too. */
export const ACCOUNT_KINDS = ['api_key', 'claude_subscription', 'openai_codex'] as const
export const AccountKind = z.enum(ACCOUNT_KINDS)
export type AccountKind = z.infer<typeof AccountKind>

/** The kinds the operators open per company; the API key is always open (founder, D9). */
export const SignInKind = AccountKind.exclude(['api_key'])
export type SignInKind = z.infer<typeof SignInKind>

/** The kinds that sign in and renew their tokens, one lease-based renewal for all (data D25). */
const SUBSCRIPTION_KINDS = [
  'claude_subscription',
  'openai_codex',
] as const satisfies readonly SignInKind[]
export type SubscriptionKind = (typeof SUBSCRIPTION_KINDS)[number]

const SUBSCRIPTIONS: ReadonlySet<AccountKind> = new Set(SUBSCRIPTION_KINDS)

export function isSubscription(kind: AccountKind): kind is SubscriptionKind {
  return SUBSCRIPTIONS.has(kind)
}

export const ACCOUNT_STATES = ['ready', 'paused', 'refused'] as const
export const AccountState = z.enum(ACCOUNT_STATES)
export type AccountState = z.infer<typeof AccountState>

/** A provider id of the router's registry, such as `anthropic` (decision 0049). */
export const ProviderId = z
  .string()
  .regex(/^[a-z0-9][a-z0-9._-]{0,63}$/)
  .brand('ProviderId')
export type ProviderId = z.infer<typeof ProviderId>

/** The longest name a person gives an account, in characters. */
export const ACCOUNT_LABEL_MAX_LENGTH = 60
/** The longest key the Hub takes, in characters. */
export const ACCOUNT_KEY_MAX_LENGTH = 4096

/** A model of a provider, as `provider/model`, with the efforts it accepts, lowest first. */
const ProviderModel = z.object({ id: ModelId, efforts: z.tuple([Effort], Effort) })

export const Provider = z.object({
  id: ProviderId,
  name: z.string().min(1),
  models: z.array(ProviderModel),
})
export type Provider = z.infer<typeof Provider>

/**
 * An account as its readers see it, never its credential (decision 0049): a key shows only its last
 * four characters. `kindOff` says the operators closed its kind for the company; it stays and comes
 * back when they open it (founder, C2).
 * `limitedUntil` is when the provider's limit ends, null once it has passed, as the database's clock
 * reads it. `assignees` are the people a company account is given to;
 * with none it is "para todos". `linkedBy` names who linked it, or is null if the recorded account cannot be resolved.
 */
export const ModelAccount = z.object({
  id: ModelAccountId,
  owner: Owner,
  kind: AccountKind,
  provider: ProviderId,
  label: z.string().min(1),
  position: z.number().int().nonnegative(),
  state: AccountState,
  limitedUntil: z.iso.datetime().nullable(),
  kindOff: z.boolean(),
  hint: z.string().length(4).nullable(),
  linkedBy: z.string().nullable(),
  linkedAt: z.iso.datetime(),
  assignees: z.array(PersonId),
})
export type ModelAccount = z.infer<typeof ModelAccount>

/**
 * The person's order for one provider (P2): the accounts the queue would call now (ready, not at
 * the limit, of an open kind), their own, then the company's given to them, in the company's
 * position, then the company's for everyone. They reorder only their own.
 */
export const ProviderOrder = z.object({ provider: ProviderId, accounts: z.array(ModelAccountId) })
export type ProviderOrder = z.infer<typeof ProviderOrder>

export const InCompany = z.object({ companyId: CompanyId })
const OfAccount = InCompany.extend({ accountId: ModelAccountId })
const OfQueue = InCompany.extend({ owner: Owner, provider: ProviderId })

/** The most models the company's automatic switch tries, in order. */
export const MODEL_FALLBACK_MAX_LENGTH = 50

/** The company's automatic switch: off with no models until someone sets it. */
export const ModelFallback = z.object({
  enabled: z.boolean(),
  chain: z.array(ModelId).max(MODEL_FALLBACK_MAX_LENGTH),
})
export type ModelFallback = z.infer<typeof ModelFallback>

/**
 * What each picker offers (P5), the one list the Hub decides: the providers with a connected
 * account in any state, with only the models those accounts serve. For the viewer, their own
 * accounts and the company's they may use; for the company, its own. A paused account still counts.
 */
const Choices = z.object({ mine: z.array(Provider), company: z.array(Provider) })

const Accounts = z.object({
  company: z.array(ModelAccount),
  mine: z.array(ModelAccount),
  order: z.array(ProviderOrder),
  kinds: z.array(SignInKind),
  defaults: Defaults,
  choices: Choices,
  fallback: ModelFallback,
  /**
   * The providers the viewer may converse with now, by id: those with an account the Builder's
   * queue would call for them (ready, not in its limit, of an open kind, theirs or given to them).
   */
  usableProviders: z.array(ProviderId),
  /** Whether the viewer changes the company's accounts and default model: the Hub's answer (C26). */
  mayManage: z.boolean(),
})

// The Hub checks the key, the name and the provider, each with its own 422 for its field.
const Connection = z.object({
  owner: Owner,
  provider: z.string().max(64),
  label: z.string().max(ACCOUNT_LABEL_MAX_LENGTH * 4),
  key: z.string().max(ACCOUNT_KEY_MAX_LENGTH),
})
/**
 * What a person edits of an account. `refused` is what the system writes, so it is read and seen,
 * and never wanted: the Hub refuses it.
 */
const AccountParts = z.object({
  label: z.string().max(ACCOUNT_LABEL_MAX_LENGTH * 4),
  state: AccountState,
})

export const READ_FAILURES = ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'] as const

export const listModelAccounts = defineOperation({
  id: 'listModelAccounts',
  summary:
    'Lists the company’s model accounts and the person’s own, their order per provider, the open kinds, the defaults and the connected providers.',
  method: 'GET',
  path: '/api/companies/{companyId}/model-accounts',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: { status: 200, body: Accounts },
  failures: READ_FAILURES,
})

export const listModelProviders = defineOperation({
  id: 'listModelProviders',
  summary: 'Lists the providers whose accounts link by an API key alone, with their models.',
  method: 'GET',
  path: '/api/model-providers',
  bodyLimit: 1024,
  success: { status: 200, body: z.object({ providers: z.array(Provider) }) },
  failures: ['SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const connectModelAccount = defineOperation({
  id: 'connectModelAccount',
  summary:
    'Links an account by its API key at the end of its provider’s queue, sealing the key, with no call to the provider.',
  method: 'POST',
  path: '/api/companies/{companyId}/model-accounts',
  write: { kind: 'command' },
  bodyLimit: 16 * 1024,
  input: { params: InCompany, body: Connection },
  attemptKey: true,
  success: { status: 201, body: z.object({ account: ModelAccount }) },
  failures: [
    ...READ_FAILURES,
    'MODEL_ACCOUNT_INVALID',
    'MODEL_ACCOUNT_LABEL_INVALID',
    'MODEL_PROVIDER_UNKNOWN',
    'IDEMPOTENCY_CONFLICT',
  ],
})

export const changeModelAccount = defineOperation({
  id: 'changeModelAccount',
  summary: 'Renames, pauses or resumes an account, over what the person saw.',
  method: 'PATCH',
  path: '/api/companies/{companyId}/model-accounts/{accountId}',
  bodyLimit: 2048,
  ...edit(AccountParts, { params: OfAccount }),
  success: { status: 200, body: z.object({ account: ModelAccount }) },
  failures: [...READ_FAILURES, 'MODEL_ACCOUNT_LABEL_INVALID', 'MODEL_ACCOUNT_LINK_AGAIN'],
})

export const assignModelAccount = defineOperation({
  id: 'assignModelAccount',
  summary:
    'Gives a company account to these people, or to everyone with none, over the list the person saw.',
  method: 'PUT',
  path: '/api/companies/{companyId}/model-accounts/{accountId}/assignees',
  // Both lists, what was seen and what is wanted.
  bodyLimit: 32 * 1024,
  ...edit(z.object({ personIds: setOf(PersonId, (id) => id).max(CAPACITY.members) }), {
    params: OfAccount,
  }),
  success: { status: 200, body: z.object({ account: ModelAccount }) },
  failures: [...READ_FAILURES, 'MODEL_ACCOUNT_PERSONAL'],
})

export const orderModelAccounts = defineOperation({
  id: 'orderModelAccounts',
  summary:
    'Orders one queue, one owner and one provider, by every one of its account ids, over the order the person saw.',
  method: 'PUT',
  path: '/api/companies/{companyId}/model-account-orders/{owner}/{provider}',
  bodyLimit: 32 * 1024,
  ...edit(z.object({ ids: z.array(ModelAccountId) }), { params: OfQueue }),
  success: { status: 200, body: z.object({ accounts: z.array(ModelAccount) }) },
  failures: READ_FAILURES,
})

export const setModelFallback = defineOperation({
  id: 'setModelFallback',
  summary:
    'Turns the company’s automatic model switch on or off and sets its chain, over what the person saw.',
  method: 'PUT',
  path: '/api/companies/{companyId}/model-fallback',
  bodyLimit: 32 * 1024,
  // The switch and its chain are one part: the person decides them together.
  ...edit(z.object({ fallback: ModelFallback }), { params: InCompany }),
  success: { status: 200, body: ModelFallback },
  failures: [...READ_FAILURES, 'MODEL_UNKNOWN'],
})

export const removeModelAccount = defineOperation({
  id: 'removeModelAccount',
  summary: 'Removes an account and its sealed credential; removing it again answers the same.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/model-accounts/{accountId}',
  write: { kind: 'command' },
  bodyLimit: 1024,
  input: { params: OfAccount },
  success: { status: 204 },
  failures: READ_FAILURES,
})

const Kinds = z.object({ kinds: z.array(SignInKind) })
const OfCompany = z.object({ companyId: CompanyId })

export const getAccountKinds = defineOperation({
  id: 'getAccountKinds',
  summary: 'Reads which sign-in kinds a client’s company may link, for the operator.',
  method: 'GET',
  path: '/api/clients/{companyId}/account-kinds',
  bodyLimit: 1024,
  input: { params: OfCompany },
  success: { status: 200, body: Kinds },
  failures: READ_FAILURES,
})

export const setAccountKinds = defineOperation({
  id: 'setAccountKinds',
  summary:
    'Sets which sign-in kinds a client’s company may link, for the operator, over the list they saw.',
  method: 'PUT',
  path: '/api/clients/{companyId}/account-kinds',
  bodyLimit: 1024,
  ...edit(z.object({ kinds: setOf(SignInKind, (kind) => kind) }), { params: OfCompany }),
  success: { status: 200, body: Kinds },
  failures: READ_FAILURES,
})

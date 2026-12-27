import type {
  AccountKind,
  Effort,
  ModelAccount,
  ModelDefault,
  PersonId,
  Provider,
  ProviderId,
  StartSource,
} from '@conexus/contracts'
import { providerOfModel, runningEffort } from '@conexus/contracts'
import { hourOf } from '../../../platform/dates.ts'
import { unconfirmedText, writeFailureText } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import type { Kept } from '../../../platform/use-kept.ts'
import { modelLabel } from './model-label.ts'

export const KIND_NAMES = {
  get api_key() {
    return i18n.t('model-accounts:kind.apiKey')
  },
  get claude_subscription() {
    return i18n.t('model-accounts:kind.claude')
  },
  get openai_codex() {
    return i18n.t('model-accounts:kind.chatgpt')
  },
} as const satisfies Record<AccountKind, string>

/** A person of the company as the assignment lists them. */
export type Person = { personId: PersonId; name: string }

/** What a failed write says: a refusal the Hub settled in its words, any other as one that may have saved. */
export function refusalText(error: unknown): string {
  return writeFailureText(
    error,
    unconfirmedText(
      i18n.t('model-accounts:unconfirmed.change'),
      i18n.t('model-accounts:unconfirmed.seeList'),
    ),
  )
}

/** What a failed write of a default says: the screen has no list to look at, so it says try again. */
export function defaultRefusalText(error: unknown): string {
  return writeFailureText(
    error,
    unconfirmedText(
      i18n.t('model-accounts:unconfirmed.change'),
      i18n.t('model-accounts:unconfirmed.retry'),
    ),
  )
}

/** The provider's name, or its id for one the key list does not hold, such as a subscription's. */
export function providerName(providers: readonly Provider[], id: ProviderId): string {
  return providers.find((one) => one.id === id)?.name ?? id
}

/** The state as a badge's tone: ready green, limited or paused amber, refused or closed red (design V35). */
export function stateTone(account: ModelAccount): 'success' | 'warning' | 'danger' | 'neutral' {
  if (account.kindOff || account.state === 'refused') return 'danger'
  if (account.state === 'paused' || account.limitedUntil !== null) return 'warning'
  return 'success'
}

/** "1ª", the place a queue gives the account. */
export function placeText(position: number): string {
  return i18n.t('model-accounts:place', { position })
}

/** The state in words (design V35); the Conexus closing the kind is told before the rest. */
export function stateText(account: ModelAccount): string {
  if (account.kindOff) return i18n.t('model-accounts:state.kindOff')
  if (account.state === 'refused') return i18n.t('model-accounts:state.refused')
  if (account.state === 'paused') return i18n.t('model-accounts:state.paused')
  return account.limitedUntil === null
    ? i18n.t('model-accounts:state.on')
    : i18n.t('model-accounts:state.limitedUntil', { hour: hourOf(account.limitedUntil) })
}

/** How the account was linked: the end of its key, or the kind of sign-in. */
export function originText(account: ModelAccount): string {
  return account.hint === null
    ? KIND_NAMES[account.kind]
    : i18n.t('model-accounts:origin.key', { hint: account.hint })
}

/** "para todos", or whom a company account is kept for. */
export function audienceText(account: ModelAccount, people: readonly Person[]): string {
  if (account.assignees.length === 0) return i18n.t('model-accounts:audience.everyone')
  const names = account.assignees.map(
    (id) =>
      people.find((person) => person.personId === id)?.name ??
      i18n.t('model-accounts:audience.someoneElse'),
  )
  return i18n.t('model-accounts:audience.reserved', { names: names.join(', ') })
}

/** The accounts of one provider, in their queue's order. */
export function queueOf(
  accounts: readonly Kept<ModelAccount>[],
  provider: ProviderId,
): Kept<ModelAccount>[] {
  return accounts
    .filter(({ item }) => item.provider === provider)
    .sort((a, b) => a.item.position - b.item.position)
}

/** The providers that hold at least one of the accounts, in the order they first appear. */
export function providersOf(accounts: readonly ModelAccount[]): ProviderId[] {
  return [...new Set(accounts.map((one) => one.provider))]
}

/** Matches without caring for case or accents, as a person types a name. */
export function plain(text: string): string {
  return text
    .normalize('NFD')
    .replaceAll(/\p{Diacritic}/gu, '')
    .toLowerCase()
}

/** What a person reads for each reasoning level a model accepts. */
export const EFFORT_LABELS = {
  get off() {
    return i18n.t('model-accounts:effort.off')
  },
  get low() {
    return i18n.t('model-accounts:effort.low')
  },
  get medium() {
    return i18n.t('model-accounts:effort.medium')
  },
  get high() {
    return i18n.t('model-accounts:effort.high')
  },
  get xhigh() {
    return i18n.t('model-accounts:effort.xhigh')
  },
  get max() {
    return i18n.t('model-accounts:effort.max')
  },
} as const satisfies Record<Effort, string>

/** "Claude Sonnet 4.5 · Alto": a model and the level it starts at. */
export function choiceText(choice: ModelDefault): string {
  return `${modelLabel(choice.model)} · ${EFFORT_LABELS[choice.effort]}`
}

/** The default at the level its model runs at: a saved level the model does not take is the one it rises to. */
export function runningDefault(providers: readonly Provider[], choice: ModelDefault): ModelDefault {
  const levels = providers
    .flatMap((one) => one.models)
    .find((one) => one.id === choice.model)?.efforts
  return levels === undefined ? choice : { ...choice, effort: runningEffort(levels, choice.effort) }
}

/** Where a new conversation's start comes from, as the line that names it ends. */
export const START_SOURCE_TEXT = {
  get mine() {
    return i18n.t('model-accounts:start.mine')
  },
  get company() {
    return i18n.t('model-accounts:start.company')
  },
  get starter() {
    return i18n.t('model-accounts:start.starter')
  },
} as const satisfies Record<StartSource, string>

/** The name of the provider of `provider/model`, or the id when the list does not hold it. */
export function modelProviderName(providers: readonly Provider[], model: ModelDefault['model']) {
  const id = providerOfModel(model)
  return providers.find((one) => one.id === id)?.name ?? id ?? model
}

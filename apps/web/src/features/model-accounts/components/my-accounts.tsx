import type { ModelAccount, ProviderOrder } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty } from '../../../components/states.tsx'
import { useKept } from '../../../platform/use-kept.ts'
import { accountsQuery, providersQuery } from '../api/queries.ts'
import { providerName, providersOf, queueOf } from '../utils/accounts.ts'
import { AccountsTable } from './accounts-table.tsx'
import { LinkAccount } from './link-account.tsx'
import { Queue } from './queue.tsx'

const route = getRouteApi('/_app/$company/settings')

/** "Sua ordem para Anthropic: Time 2, Time 1": the person's own, then those given, then the company's. */
function OrderLine(props: {
  entry: ProviderOrder
  accounts: readonly ModelAccount[]
  name: string
}) {
  const { t } = useTranslation('model-accounts')
  const names = props.entry.accounts.flatMap(
    (id) => props.accounts.find((one) => one.id === id)?.label ?? [],
  )
  if (names.length === 0) return null
  return (
    <li className="text-label text-text-2">
      {t('mine.order', { name: props.name, value: names.join(', ') })}
    </li>
  )
}

/**
 * "Suas contas": the person's own accounts in this company, which they link, order, pause, rename
 * and remove, and the order each provider is tried in for them.
 */
export function MyAccounts() {
  const { t } = useTranslation('model-accounts')
  const { companyId } = route.useRouteContext()
  const accounts = useSuspenseQuery(accountsQuery(companyId)).data
  const { providers } = useSuspenseQuery(providersQuery).data
  const section = useRef<HTMLElement>(null)
  // A removed account stays in its queue while a person holds something on it (card #2426).
  const kept = useKept(accounts.mine, (one) => one.id)
  const { mine, company } = accounts
  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={t('mine.accounts')}
      className="flex w-full flex-col gap-lg"
    >
      <PageHeader
        level="section"
        title={t('mine.accounts')}
        actions={
          <LinkAccount
            companyId={companyId}
            owner="me"
            hasAccounts={mine.length > 0}
            providers={providers}
            kinds={accounts.kinds}
          />
        }
      />
      {mine.length === 0 && <Empty>{t('mine.none')}</Empty>}
      {kept.length > 0 && (
        <AccountsTable bare={mine.length === 0}>
          {providersOf(kept.map((one) => one.item)).map((provider) => (
            <Queue
              key={provider}
              companyId={companyId}
              owner="me"
              provider={provider}
              providerName={providerName(providers, provider)}
              accounts={queueOf(kept, provider)}
              people={[]}
              powers={{ act: true, assign: false }}
              canOrder
              onRemoved={() => section.current?.focus()}
            />
          ))}
        </AccountsTable>
      )}
      {accounts.order.length > 0 && (
        <ul className="flex flex-col gap-xs">
          {accounts.order.map((entry) => (
            <OrderLine
              key={entry.provider}
              entry={entry}
              accounts={[...mine, ...company]}
              name={providerName(providers, entry.provider)}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

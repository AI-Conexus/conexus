import type { ModelFallback } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty } from '../../../components/states.tsx'
import { useKept } from '../../../platform/use-kept.ts'
import { everyMemberQuery } from '../../identity/api/queries.ts'
import { accountsQuery, providersQuery } from '../api/queries.ts'
import { providerName, providersOf, queueOf } from '../utils/accounts.ts'
import { modelLabel } from '../utils/model-label.ts'
import { AccountsTable } from './accounts-table.tsx'
import { LinkAccount } from './link-account.tsx'
import { ModelFallbackSection } from './model-fallback.tsx'
import { Queue } from './queue.tsx'

const route = getRouteApi('/_app/$company/settings')

/** The automatic switch as a member reads it, without a way to change. */
function ModelSettingsRead(props: { fallback: ModelFallback }) {
  const { t } = useTranslation('model-accounts')
  const { chain, enabled } = props.fallback
  return (
    <dl className="grid w-full max-w-column grid-cols-[auto_1fr] items-baseline gap-x-lg gap-y-sm">
      <dt className="text-label text-text-2">{t('fallback.title')}</dt>
      <dd>
        {enabled ? t('on') : t('off')}
        {chain.length > 0 && `: ${chain.map(modelLabel).join(', ')}`}
      </dd>
    </dl>
  )
}

/**
 * "Contas da empresa": the company's accounts, a queue per provider. An owner or an administrator
 * changes them; a member reads them and is told who can (web W34, design V29), the Hub's
 * `mayManage`. After a removal focus moves to the section, as the row it was on is gone.
 */
export function CompanyAccounts() {
  const { t } = useTranslation('model-accounts')
  const { companyId } = route.useRouteContext()
  const accounts = useSuspenseQuery(accountsQuery(companyId)).data
  const { providers } = useSuspenseQuery(providersQuery).data
  const members = useSuspenseQuery(everyMemberQuery(companyId)).data
  const section = useRef<HTMLElement>(null)
  // A removed account stays in its queue while a person holds something on it (card #2426).
  const kept = useKept(accounts.company, (one) => one.id)
  const { company, mayManage } = accounts
  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label={t('company.accounts')}
      className="flex w-full flex-col gap-lg"
    >
      <PageHeader
        level="section"
        title={t('company.accounts')}
        actions={
          mayManage && (
            <LinkAccount
              companyId={companyId}
              owner="company"
              hasAccounts={company.length > 0}
              providers={providers}
              kinds={accounts.kinds}
            />
          )
        }
      />
      {!mayManage && <p className="text-text-2">{t('company.adminOnly')}</p>}
      {company.length === 0 && <Empty>{t('company.none')}</Empty>}
      {kept.length > 0 && (
        <AccountsTable bare={company.length === 0}>
          {providersOf(kept.map((one) => one.item)).map((provider) => (
            <Queue
              key={provider}
              companyId={companyId}
              owner="company"
              provider={provider}
              providerName={providerName(providers, provider)}
              accounts={queueOf(kept, provider)}
              people={members}
              powers={{ act: mayManage, assign: mayManage }}
              canOrder={mayManage}
              onRemoved={() => section.current?.focus()}
            />
          ))}
        </AccountsTable>
      )}
    </section>
  )
}

/** The automatic switch, under the company's accounts: an owner or an administrator changes it. */
export function CompanySwitch() {
  const { companyId } = route.useRouteContext()
  const accounts = useSuspenseQuery(accountsQuery(companyId)).data
  return accounts.mayManage ? (
    <ModelFallbackSection
      companyId={companyId}
      providers={accounts.choices.company}
      fallback={accounts.fallback}
    />
  ) : (
    <ModelSettingsRead fallback={accounts.fallback} />
  )
}

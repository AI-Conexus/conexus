import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { buttonVariants } from '../../../../../components/ui/button.tsx'
import { accountsQuery, providersQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { LinkAccount } from '../../../../../hub/model-accounts/components/link-account.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

/** Step 2: a model account for the company, in step 11's three ways, or "Fazer depois". */
function Step() {
  const { t } = useTranslation('model-accounts')
  const { companyId } = Route.useParams()
  const accounts = useQuery(accountsQuery(companyId))
  const providers = useQuery(providersQuery)
  const linked = (accounts.data?.company.length ?? 0) > 0
  return (
    <>
      <p className="text-text-2">{t('welcome.text')}</p>
      {accounts.data && providers.data && (
        <LinkAccount
          companyId={companyId}
          owner="company"
          hasAccounts={linked}
          saysLinked
          providers={providers.data.providers}
          kinds={accounts.data.kinds}
        />
      )}
      <div className="flex justify-end">
        <Link
          to="/companies/$companyId/welcome/team"
          params={{ companyId }}
          className={buttonVariants({ variant: linked ? 'default' : 'ghost' })}
        >
          {linked ? t('welcome.continue') : t('welcome.later')}
        </Link>
      </div>
    </>
  )
}

export const Route = createFileRoute('/_app/companies/$companyId_/welcome/model-account')({
  staticData: { place: i18n.t('model-accounts:welcome.title'), step: 2 },
  loader: async ({ context, params }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(accountsQuery(params.companyId)),
        queryClient.query(providersQuery),
      ]),
    )
  },
  component: Step,
})

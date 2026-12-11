import { createFileRoute } from '@tanstack/react-router'
import { KeyRoundIcon } from 'lucide-react'
import { RouteReadFailure } from '../../../../../components/states.tsx'
import { everyMemberQuery } from '../../../../../hub/identity/api/queries.ts'
import { accountsQuery, providersQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { ModelAccounts } from '../../../../../hub/model-accounts/components/model-accounts.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/model-accounts')({
  staticData: {
    section: {
      group: 'you',
      label: i18n.t('model-accounts:modelAccounts'),
      icon: KeyRoundIcon,
      summary: i18n.t('model-accounts:sectionText'),
      order: 20,
      keywords: [
        'modelo',
        'chave',
        'assinatura',
        'claude',
        'google',
        i18n.t('model-accounts:keyword.fallback'),
      ],
    },
  },
  loader: async ({ context, params }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(accountsQuery(params.companyId)),
        queryClient.query(providersQuery),
        queryClient.query(everyMemberQuery(params.companyId)),
      ]),
    )
  },
  errorComponent: RouteReadFailure,
  component: ModelAccounts,
})

import { createFileRoute } from '@tanstack/react-router'
import { KeyRoundIcon } from 'lucide-react'
import { RouteReadFailure } from '../../../../components/states.tsx'
import { everyMemberQuery } from '../../../../features/identity/api/queries.ts'
import { accountsQuery, providersQuery } from '../../../../features/model-accounts/api/queries.ts'
import { ModelAccounts } from '../../../../features/model-accounts/components/model-accounts.tsx'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/settings/model-accounts')({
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
  loader: async ({ context }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(accountsQuery(context.companyId)),
        queryClient.query(providersQuery),
        queryClient.query(everyMemberQuery(context.companyId)),
      ]),
    )
  },
  errorComponent: RouteReadFailure,
  component: ModelAccounts,
})

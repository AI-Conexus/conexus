import { createFileRoute } from '@tanstack/react-router'
import { SlidersHorizontalIcon } from 'lucide-react'
import { accountsQuery, providersQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { CompanyDefaults } from '../../../../../hub/model-accounts/components/company-defaults.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/defaults')({
  staticData: {
    section: {
      group: 'company',
      label: i18n.t('model-accounts:company.defaults'),
      icon: SlidersHorizontalIcon,
      summary: i18n.t('model-accounts:company.defaultsText'),
      order: 35,
      keywords: [
        i18n.t('model-accounts:keyword.reasoning'),
        i18n.t('model-accounts:keyword.defaultModel'),
        'modelo',
        i18n.t('model-accounts:keyword.newConversation'),
      ],
    },
  },
  loader: async ({ context, params }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(accountsQuery(params.companyId)),
        queryClient.query(providersQuery),
      ]),
    )
  },
  component: CompanyDefaults,
})

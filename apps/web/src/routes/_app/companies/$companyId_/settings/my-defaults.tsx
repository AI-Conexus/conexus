import { createFileRoute } from '@tanstack/react-router'
import { SlidersHorizontalIcon } from 'lucide-react'
import { accountsQuery, providersQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { MyDefaults } from '../../../../../hub/model-accounts/components/my-defaults.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/my-defaults')({
  staticData: {
    section: {
      group: 'you',
      label: i18n.t('model-accounts:mine.defaults'),
      icon: SlidersHorizontalIcon,
      summary: i18n.t('model-accounts:mine.defaultsText'),
      order: 25,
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
  component: MyDefaults,
})

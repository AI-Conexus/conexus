import { createFileRoute } from '@tanstack/react-router'
import { SlidersHorizontalIcon } from 'lucide-react'
import { accountsQuery, providersQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { MyDefaults } from '../../../../../hub/model-accounts/components/my-defaults.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/my-defaults')({
  staticData: {
    section: {
      group: 'you',
      label: 'Meus padrões',
      icon: SlidersHorizontalIcon,
      summary: 'O modelo e o raciocínio com que as suas conversas novas começam.',
      order: 25,
      keywords: ['raciocínio', 'modelo padrão', 'modelo', 'conversa nova'],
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

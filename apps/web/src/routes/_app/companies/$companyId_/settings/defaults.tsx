import { createFileRoute } from '@tanstack/react-router'
import { SlidersHorizontalIcon } from 'lucide-react'
import { accountsQuery, providersQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { CompanyDefaults } from '../../../../../hub/model-accounts/components/company-defaults.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/defaults')({
  staticData: {
    section: {
      group: 'company',
      label: 'Padrões da empresa',
      icon: SlidersHorizontalIcon,
      summary: 'O modelo e o raciocínio com que as conversas novas da empresa começam.',
      order: 35,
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
  component: CompanyDefaults,
})

import { createFileRoute } from '@tanstack/react-router'
import { KeyRoundIcon } from 'lucide-react'
import { RouteReadFailure } from '../../../../../components/states.tsx'
import { everyMemberQuery } from '../../../../../hub/identity/api/queries.ts'
import { accountsQuery, providersQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { ModelAccounts } from '../../../../../hub/model-accounts/components/model-accounts.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/model-accounts')({
  staticData: {
    section: {
      group: 'you',
      label: 'Contas de modelo',
      icon: KeyRoundIcon,
      summary:
        'As contas que o Conexus e os agentes da empresa usam, na ordem em que tentam cada uma.',
      order: 20,
      keywords: ['modelo', 'chave', 'assinatura', 'claude', 'google', 'troca automática'],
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

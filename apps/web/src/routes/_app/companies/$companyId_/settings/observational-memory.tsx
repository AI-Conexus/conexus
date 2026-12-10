import { createFileRoute } from '@tanstack/react-router'
import { BrainIcon } from 'lucide-react'
import { accountsQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { observationalMemoryModelsQuery } from '../../../../../hub/observational-memory/api/queries.ts'
import { ObservationalMemorySettings } from '../../../../../hub/observational-memory/components/settings.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/observational-memory')({
  staticData: {
    section: {
      group: 'company',
      label: 'Memória observacional',
      icon: BrainIcon,
      summary: 'Os modelos que observam as conversas e guardam o que importa.',
      order: 40,
      keywords: ['observador', 'refletor', 'modelo'],
    },
  },
  loader: async ({ context, params }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(observationalMemoryModelsQuery(params.companyId)),
        queryClient.query(accountsQuery(params.companyId)),
      ]),
    )
  },
  component: ObservationalMemorySettings,
})

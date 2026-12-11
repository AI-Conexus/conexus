import { createFileRoute } from '@tanstack/react-router'
import { BrainIcon } from 'lucide-react'
import { accountsQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { observationalMemoryModelsQuery } from '../../../../../hub/observational-memory/api/queries.ts'
import { ObservationalMemorySettings } from '../../../../../hub/observational-memory/components/settings.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/observational-memory')({
  staticData: {
    section: {
      group: 'company',
      label: i18n.t('observational-memory:title'),
      icon: BrainIcon,
      summary: i18n.t('observational-memory:text'),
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

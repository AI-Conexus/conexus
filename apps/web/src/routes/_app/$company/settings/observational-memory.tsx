import { createFileRoute } from '@tanstack/react-router'
import { BrainIcon } from 'lucide-react'
import { accountsQuery } from '../../../../features/model-accounts/api/queries.ts'
import { observationalMemoryModelsQuery } from '../../../../features/observational-memory/api/queries.ts'
import { ObservationalMemorySettings } from '../../../../features/observational-memory/components/settings.tsx'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/settings/observational-memory')({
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
  loader: async ({ context }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(observationalMemoryModelsQuery(context.companyId)),
        queryClient.query(accountsQuery(context.companyId)),
      ]),
    )
  },
  component: ObservationalMemorySettings,
})

import { createFileRoute } from '@tanstack/react-router'
import { GlobeIcon } from 'lucide-react'
import { companyQuery } from '../../../../features/identity/api/queries.ts'
import {
  networkDomainsQuery,
  openAllNetworkQuery,
} from '../../../../features/network/api/queries.ts'
import {
  NetworkPending,
  NetworkReadFailure,
  NetworkSettings,
} from '../../../../features/network/components/page.tsx'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/settings/network')({
  staticData: {
    section: {
      group: 'company',
      label: i18n.t('network:title'),
      icon: GlobeIcon,
      summary: i18n.t('network:sectionText'),
      order: 47,
      keywords: ['internet', i18n.t('network:keywordDomain'), 'rede', 'site'],
    },
  },
  loader: async ({ context }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(companyQuery(context.companyId)),
        queryClient.query(networkDomainsQuery(context.companyId)),
        queryClient.query(openAllNetworkQuery(context.companyId)),
      ]),
    )
  },
  pendingComponent: NetworkPending,
  errorComponent: NetworkReadFailure,
  component: NetworkSettings,
})

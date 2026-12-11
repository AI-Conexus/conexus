import { createFileRoute } from '@tanstack/react-router'
import { GlobeIcon } from 'lucide-react'
import { companyQuery } from '../../../../../hub/identity/api/queries.ts'
import { networkDomainsQuery, openAllNetworkQuery } from '../../../../../hub/network/api/queries.ts'
import {
  NetworkPending,
  NetworkReadFailure,
  NetworkSettings,
} from '../../../../../hub/network/components/page.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/network')({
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
  loader: async ({ context, params }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(companyQuery(params.companyId)),
        queryClient.query(networkDomainsQuery(params.companyId)),
        queryClient.query(openAllNetworkQuery(params.companyId)),
      ]),
    )
  },
  pendingComponent: NetworkPending,
  errorComponent: NetworkReadFailure,
  component: NetworkSettings,
})

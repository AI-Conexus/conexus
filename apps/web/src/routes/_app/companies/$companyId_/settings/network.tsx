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

export const Route = createFileRoute('/_app/companies/$companyId_/settings/network')({
  staticData: {
    section: {
      group: 'company',
      label: 'Internet',
      icon: GlobeIcon,
      summary: 'Os sites que as máquinas dos agentes alcançam.',
      order: 47,
      keywords: ['internet', 'domínio', 'rede', 'site'],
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

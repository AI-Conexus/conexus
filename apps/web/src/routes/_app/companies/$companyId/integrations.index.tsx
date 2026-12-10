import { createFileRoute } from '@tanstack/react-router'
import { connectionsQuery } from '../../../../hub/connectors/api/queries.ts'
import { Integrations } from '../../../../hub/connectors/components/integrations.tsx'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { RouteReadFailure } from '../../../../ui/states.tsx'

export const Route = createFileRoute('/_app/companies/$companyId/integrations/')({
  staticData: { place: 'Integrações' },
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.query(connectionsQuery(params.companyId))),
  errorComponent: RouteReadFailure,
  component: Integrations,
})

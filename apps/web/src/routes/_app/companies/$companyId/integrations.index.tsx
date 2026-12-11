import { createFileRoute } from '@tanstack/react-router'
import { RouteReadFailure } from '../../../../components/states.tsx'
import { connectionsQuery } from '../../../../hub/connectors/api/queries.ts'
import { Integrations } from '../../../../hub/connectors/components/integrations.tsx'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId/integrations/')({
  staticData: { place: i18n.t('connectors:page.title') },
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.query(connectionsQuery(params.companyId))),
  errorComponent: RouteReadFailure,
  component: Integrations,
})

import { createFileRoute } from '@tanstack/react-router'
import { RouteReadFailure } from '../../../components/states.tsx'
import { connectionsQuery } from '../../../hub/connectors/api/queries.ts'
import { Integrations } from '../../../hub/connectors/components/integrations.tsx'
import { useLastCopies } from '../../../hub/copies/api/sources.ts'
import { readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/integrations/')({
  staticData: { place: i18n.t('connectors:page.title') },
  loader: ({ context }) =>
    readOrNotFound(context.queryClient.query(connectionsQuery(context.companyId))),
  errorComponent: RouteReadFailure,
  component: IntegrationsRoute,
})

// The route composes the two subjects: a connection's state and its copy's last round.
function IntegrationsRoute() {
  const { companyId, may } = Route.useRouteContext()
  return <Integrations lastCopies={useLastCopies(companyId)} mayCopy={may.manageCopies} />
}

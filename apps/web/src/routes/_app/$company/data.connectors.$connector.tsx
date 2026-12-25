import { createFileRoute } from '@tanstack/react-router'
import { RouteReadFailure } from '../../../components/states.tsx'
import { connectionsQuery } from '../../../hub/connectors/api/queries.ts'
import { ConnectorPage } from '../../../hub/connectors/components/connector-page.tsx'
import { readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/connectors/$connector')({
  staticData: { place: i18n.t('common:nav.sources') },
  loader: ({ context }) =>
    readOrNotFound(context.queryClient.query(connectionsQuery(context.companyId))),
  errorComponent: RouteReadFailure,
  component: ConnectorRoute,
})

function ConnectorRoute() {
  const { companyId } = Route.useRouteContext()
  const { connector } = Route.useParams()
  return <ConnectorPage companyId={companyId} connectorId={connector} />
}

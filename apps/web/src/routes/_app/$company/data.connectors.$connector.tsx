import { createFileRoute } from '@tanstack/react-router'
import { NotFound, RouteReadFailure } from '../../../components/states.tsx'
import { useLastCopies } from '../../../features/catalog/api/sources.ts'
import { connectionsQuery } from '../../../features/connectors/api/queries.ts'
import { ConnectorPage } from '../../../features/connectors/components/connector-page.tsx'
import { readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/connectors/$connector')({
  staticData: { place: i18n.t('common:nav.sources') },
  loader: ({ context }) =>
    readOrNotFound(context.queryClient.query(connectionsQuery(context.companyId))),
  errorComponent: RouteReadFailure,
  // The page finds no such connector while it draws.
  notFoundComponent: () => <NotFound />,
  component: ConnectorRoute,
})

function ConnectorRoute() {
  const { companyId } = Route.useRouteContext()
  const { connector } = Route.useParams()
  const lastCopies = useLastCopies(companyId)
  return <ConnectorPage companyId={companyId} connectorId={connector} lastCopies={lastCopies} />
}

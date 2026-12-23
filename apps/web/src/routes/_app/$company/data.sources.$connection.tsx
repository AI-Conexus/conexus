import { createFileRoute } from '@tanstack/react-router'
import { connectionQuery, connectionsQuery } from '../../../hub/connectors/api/queries.ts'
import { connectionEntry } from '../../../hub/connectors/utils/params.ts'
import { SourcePage, SourceReadFailure } from '../../../hub/copies/components/source-page.tsx'
import { readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/sources/$connection')({
  staticData: { place: i18n.t('common:nav.sources') },
  ...connectionEntry,
  loader: ({ context }) =>
    readOrNotFound(
      Promise.all([
        context.queryClient.query(connectionsQuery(context.companyId)),
        context.queryClient.query(connectionQuery(context.companyId, context.connectionId)),
      ]),
    ),
  errorComponent: SourceReadFailure,
  component: SourceRoute,
})

function SourceRoute() {
  const { companyId, connectionId } = Route.useRouteContext()
  return <SourcePage companyId={companyId} connectionId={connectionId} />
}

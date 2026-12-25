import { createFileRoute, notFound } from '@tanstack/react-router'
import { connectionQuery, connectionsQuery } from '../../../hub/connectors/api/queries.ts'
import { connectionEntry } from '../../../hub/connectors/utils/params.ts'
import { lakeCatalogQuery } from '../../../hub/copies/api/lake-queries.ts'
import { SourcePage, SourceReadFailure } from '../../../hub/copies/components/source-page.tsx'
import { SourceReaders } from '../../../hub/data/components/source-readers.tsx'
import { readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/sources/$connection')({
  staticData: { place: i18n.t('common:nav.sources') },
  ...connectionEntry,
  loader: async ({ context }) => {
    const [, , copied] = await readOrNotFound(
      Promise.all([
        context.queryClient.query(connectionsQuery(context.companyId)),
        context.queryClient.query(connectionQuery(context.companyId, context.connectionId)),
        context.queryClient.query(lakeCatalogQuery(context.companyId)),
      ]),
    )
    // Who reads none of the connection's tables does not find its source.
    const reads = copied.tables.some((table) => table.connection?.id === context.connectionId)
    if (!context.may.manageCopies && !reads) throw notFound()
  },
  errorComponent: SourceReadFailure,
  component: SourceRoute,
})

function SourceRoute() {
  const { companyId, connectionId, may } = Route.useRouteContext()
  return (
    <SourcePage
      companyId={companyId}
      connectionId={connectionId}
      readers={
        may.readDataReads ? (
          <SourceReaders companyId={companyId} connectionId={connectionId} />
        ) : null
      }
    />
  )
}

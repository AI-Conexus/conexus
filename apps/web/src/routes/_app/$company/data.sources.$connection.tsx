import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { connectionQuery, connectionsQuery } from '../../../hub/connectors/api/queries.ts'
import {
  ConnectionPage,
  ConnectionReadFailure,
} from '../../../hub/connectors/components/connection-page.tsx'
import { connectionEntry } from '../../../hub/connectors/utils/params.ts'
import { useLastCopies } from '../../../hub/copies/api/sources.ts'
import { SourceCopies } from '../../../hub/copies/components/source-copies.tsx'
import { SourceReaders } from '../../../hub/data/components/source-readers.tsx'
import { readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

// `testar` is how "Ligar e testar" hands the new connection to its page; the page clears it.
const Search = z.object({ testar: z.literal(true).optional().catch(undefined) })

export const Route = createFileRoute('/_app/$company/data/sources/$connection')({
  staticData: { place: i18n.t('common:nav.sources') },
  ...connectionEntry,
  validateSearch: Search,
  loader: ({ context }) =>
    readOrNotFound(
      Promise.all([
        context.queryClient.query(connectionsQuery(context.companyId)),
        context.queryClient.query(connectionQuery(context.companyId, context.connectionId)),
      ]),
    ),
  errorComponent: ConnectionReadFailure,
  component: SourceRoute,
})

// The route composes the subjects: a connection's state, its copy and who read its data.
function SourceRoute() {
  const { companyId, connectionId, may } = Route.useRouteContext()
  return (
    <ConnectionPage
      lastCopies={useLastCopies(companyId)}
      mayCopy={may.manageCopies}
      renderCopies={({ connection, entry, access }) => (
        <SourceCopies
          companyId={companyId}
          connection={connection}
          entry={entry}
          access={access}
          readers={
            may.readDataReads ? (
              <SourceReaders companyId={companyId} connectionId={connectionId} />
            ) : null
          }
        />
      )}
    />
  )
}

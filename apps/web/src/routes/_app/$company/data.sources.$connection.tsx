import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { summaryOfLake, useLastCopies } from '../../../features/catalog/api/sources.ts'
import { connectionFailure } from '../../../features/catalog/components/connection-failure.tsx'
import { SourceCopies } from '../../../features/catalog/components/source-copies.tsx'
import { useLakeTables } from '../../../features/connectors/api/lake-queries.ts'
import { connectionQuery, connectionsQuery } from '../../../features/connectors/api/queries.ts'
import {
  ConnectionPage,
  ConnectionReadFailure,
} from '../../../features/connectors/components/connection-page.tsx'
import { connectionEntry } from '../../../features/connectors/utils/params.ts'
import { SourceReaders } from '../../../features/data/components/source-readers.tsx'
import { readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

// `testar` is how "Ligar e testar" hands the new connection to its page, and `copiar` how the
// provider's return asks for what to copy next; the page clears both.
const Search = z.object({
  testar: z.literal(true).optional().catch(undefined),
  copiar: z.literal(true).optional().catch(undefined),
})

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

/** The last copies, with this connection's read table by table: one table's fall shows on its page even after a later round closed. */
function useLastCopiesWith(companyId: CompanyId, connectionId: ConnectionId) {
  const listed = useLastCopies(companyId)
  const lake = useLakeTables(companyId, connectionId)
  const own = lake.data && summaryOfLake(lake.data)
  if (!own || (own.outcome !== 'ERROR' && listed.get(connectionId))) return listed
  return new Map(listed).set(connectionId, own)
}

// The route composes the subjects: a connection's state, its copy and who read its data.
function SourceRoute() {
  const { companyId, connectionId, may } = Route.useRouteContext()
  return (
    <ConnectionPage
      lastCopies={useLastCopiesWith(companyId, connectionId)}
      mayCopy={may.manageCopies}
      renderFailure={(of) => connectionFailure({ companyId, ...of })}
      renderCopies={({ connection, entry, access, arrived, choose }) => (
        <SourceCopies
          arrived={arrived}
          choose={choose}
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

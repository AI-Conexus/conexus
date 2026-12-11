import type { CompanyId } from '@conexus/hub-api'
import { ConnectionId, ConnectionSlug } from '@conexus/hub-api'
import type { QueryClient } from '@tanstack/react-query'
import type { ParsedLocation } from '@tanstack/react-router'
import { notFound, redirect } from '@tanstack/react-router'
import { HubFailure, idOrNotFound } from '../../../platform/hub.ts'
import { connectionBySlugQuery, connectionQuery } from '../api/queries.ts'

/** What a connection's address holds: its slug, or its id (from before, or a list without slugs). */
type ConnectionAddress = ConnectionSlug | ConnectionId

type Entry = {
  context: { queryClient: QueryClient; companyId: CompanyId }
  params: { connection: ConnectionAddress }
  location: ParsedLocation
}

/**
 * The guard of a connection's page, at `/<nickname>/integrations/<slug>` (#2136). The slug is fixed,
 * so it is resolved once and the page reads the id from the route's context. A slug can have the
 * shape of an id (one linked while the Hub ran an image without slugs keeps its random one), so the
 * address is read by the slug first and by the id only when no connection has that slug; a
 * connection found by its id goes to its slug's address. A connection gone shows the route's
 * failure, as its read by id does.
 */
async function enterConnection(input: Entry): Promise<{ connectionId: ConnectionId }> {
  const { queryClient, companyId } = input.context
  const { connection } = input.params
  const id = ConnectionId.safeParse(connection)
  const slug = ConnectionSlug.safeParse(connection)
  if (slug.success) {
    try {
      const named = await queryClient.ensureQueryData(connectionBySlugQuery(companyId, slug.data))
      return { connectionId: named.connection.id }
    } catch (error) {
      const gone = error instanceof HubFailure && error.code === 'CONNECTION_NOT_FOUND'
      if (!gone || !id.success) throw error
    }
  }
  if (!id.success) throw notFound()
  const { connection: found } = await queryClient.query(connectionQuery(companyId, id.data))
  const href = input.location.href.replace(
    `/integrations/${connection}`,
    `/integrations/${found.slug}`,
  )
  throw redirect({ href, replace: true })
}

/** The options of a connection's page: its `$connection`, which only a slug or an id can be. */
export const connectionEntry = {
  params: {
    parse: (raw: { connection: string }): { connection: ConnectionAddress } => ({
      connection:
        ConnectionId.safeParse(raw.connection).data ?? idOrNotFound(ConnectionSlug, raw.connection),
    }),
    stringify: (p: { connection: ConnectionAddress }) => p,
  },
  beforeLoad: enterConnection,
}

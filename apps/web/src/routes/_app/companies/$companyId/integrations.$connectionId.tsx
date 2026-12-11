import { ConnectionId } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { connectionQuery, connectionsQuery } from '../../../../hub/connectors/api/queries.ts'
import {
  ConnectionPage,
  ConnectionReadFailure,
} from '../../../../hub/connectors/components/connection-page.tsx'
import { idOrNotFound, readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

// `testar` is how "Ligar e testar" hands the new connection to its page; the page clears it.
const Search = z.object({ testar: z.literal(true).optional().catch(undefined) })

export const Route = createFileRoute('/_app/companies/$companyId/integrations/$connectionId')({
  staticData: { place: i18n.t('connectors:page.title') },
  params: {
    parse: (raw) => ({ connectionId: idOrNotFound(ConnectionId, raw.connectionId) }),
    stringify: (p) => p,
  },
  validateSearch: Search,
  loader: ({ context, params }) =>
    readOrNotFound(
      Promise.all([
        context.queryClient.query(connectionsQuery(params.companyId)),
        context.queryClient.query(connectionQuery(params.companyId, params.connectionId)),
      ]),
    ),
  errorComponent: ConnectionReadFailure,
  component: ConnectionPage,
})

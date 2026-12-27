import { listClients } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { clientsQuery } from '../../../../features/operations/api/queries.ts'
import { Clients } from '../../../../features/operations/components/clients.tsx'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/operations/clients/')({
  staticData: { place: i18n.t('operations:list.title') },
  validateSearch: listClients.input.query
    .extend({ notice: z.enum(['deleted', 'gone', 'unconfirmed']).optional().catch(undefined) })
    .catch({}),
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ context, deps }) => readOrNotFound(context.queryClient.query(clientsQuery(deps.page))),
  component: Clients,
})

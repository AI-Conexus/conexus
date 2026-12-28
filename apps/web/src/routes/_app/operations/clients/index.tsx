import { listClients } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { clientsQuery } from '../../../../features/operations/api/queries.ts'
import { Clients } from '../../../../features/operations/components/clients.tsx'
import { readOrFirstPage } from '../../../../lib/hub.ts'
import { i18n } from '../../../../lib/i18n.ts'

export const Route = createFileRoute('/_app/operations/clients/')({
  staticData: { place: i18n.t('operations:list.title') },
  validateSearch: listClients.input.query
    .extend({ notice: z.enum(['deleted', 'gone', 'unconfirmed']).optional().catch(undefined) })
    .catch({}),
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ context, deps, location }) =>
    readOrFirstPage(context.queryClient.query(clientsQuery(deps.page)), location.search, 'page'),
  component: Clients,
})

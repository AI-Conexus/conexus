import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { z } from 'zod'
import { RouteReadFailure } from '../../../components/states.tsx'
import { Sources } from '../../../features/catalog/components/sources.tsx'
import { connectionsQuery } from '../../../features/connectors/api/queries.ts'
import { readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

// The open view is a value of the address (web W18): no value is "Ligadas".
const Search = z.object({ view: z.literal('connectors').optional().catch(undefined) })

export const Route = createFileRoute('/_app/$company/data/sources/')({
  staticData: { place: i18n.t('common:nav.sources') },
  validateSearch: Search,
  loader: ({ context }) =>
    readOrNotFound(context.queryClient.query(connectionsQuery(context.companyId))),
  errorComponent: RouteReadFailure,
  component: SourcesRoute,
})

function SourcesRoute() {
  const { companyId } = Route.useRouteContext()
  const { view } = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  return (
    <Sources
      companyId={companyId}
      view={view ?? 'linked'}
      onView={(next) =>
        void navigate({ search: next === 'connectors' ? { view: next } : {}, replace: true })
      }
    />
  )
}

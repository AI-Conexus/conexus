import { createFileRoute, redirect } from '@tanstack/react-router'
import { DataHome } from '../../../hub/copies/components/data-home.tsx'
import { catalogSearchOf, LegacyDataSearch } from '../../../platform/data-search.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/')({
  staticData: { place: i18n.t('copies:overview.title') },
  validateSearch: LegacyDataSearch,
  beforeLoad: ({ params, search }) => {
    const catalog = catalogSearchOf(search)
    if (catalog !== undefined)
      throw redirect({ to: '/$company/data/catalog', params, search: catalog })
  },
  component: DataRoute,
})

function DataRoute() {
  const { companyId } = Route.useRouteContext()
  return <DataHome companyId={companyId} />
}

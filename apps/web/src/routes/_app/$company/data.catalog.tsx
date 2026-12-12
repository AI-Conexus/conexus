import { createFileRoute } from '@tanstack/react-router'
import { DataPage } from '../../../hub/copies/components/data-page.tsx'
import { DataLayer, DataSearch } from '../../../platform/data-search.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/catalog')({
  staticData: { place: i18n.t('common:nav.catalog') },
  validateSearch: DataSearch,
  component: CatalogRoute,
})

function CatalogRoute() {
  const { companyId } = Route.useRouteContext()
  const { layer = DataLayer.enum.bronze, folder } = Route.useSearch()
  return <DataPage companyId={companyId} layer={layer} folder={folder} />
}

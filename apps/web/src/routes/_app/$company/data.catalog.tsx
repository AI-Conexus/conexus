import { createFileRoute } from '@tanstack/react-router'
import { CatalogHome } from '../../../features/catalog/components/catalog-home.tsx'
import { LayerPage } from '../../../features/catalog/components/layer-page.tsx'
import { useMay } from '../../../features/catalog/utils/member.ts'
import { DataSearch } from '../../../platform/data-search.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/catalog')({
  staticData: { place: i18n.t('common:nav.catalog') },
  validateSearch: DataSearch,
  component: CatalogRoute,
})

function CatalogRoute() {
  const { companyId } = Route.useRouteContext()
  const { layer, folder } = Route.useSearch()
  const may = useMay()
  if (layer === undefined) return <CatalogHome companyId={companyId} />
  const shown = layer === 'apps' && !may.viewAppData ? 'bronze' : layer
  return <LayerPage companyId={companyId} layer={shown} folder={folder ?? null} />
}

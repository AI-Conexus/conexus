import { createFileRoute } from '@tanstack/react-router'
import { DataPage } from '../../../../hub/copies/components/data-page.tsx'
import { DataLayer, DataSearch } from '../../../../hub/copies/utils/search.ts'
import { i18n } from '../../../../platform/i18n.ts'

// The company's data, with its layer and folder in the address (web W18).
export const Route = createFileRoute('/_app/companies/$companyId/data/')({
  staticData: { place: i18n.t('copies:title') },
  validateSearch: DataSearch,
  component: DataRoute,
})

function DataRoute() {
  const { companyId } = Route.useParams()
  const { layer = DataLayer.enum.raw, folder } = Route.useSearch()
  return <DataPage companyId={companyId} layer={layer} folder={folder} />
}

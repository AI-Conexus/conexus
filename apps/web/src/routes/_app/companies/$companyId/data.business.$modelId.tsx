import { TreatmentModelId } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { ExploreLink } from '../../../../hub/explorer/components/explore-link.tsx'
import { BusinessModelPage } from '../../../../hub/treatment/components/treated-table.tsx'
import { BusinessSearch } from '../../../../hub/treatment/utils/tabs.ts'
import { idOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId/data/business/$modelId')({
  staticData: { place: i18n.t('copies:title') },
  params: {
    parse: (raw) => ({ modelId: idOrNotFound(TreatmentModelId, raw.modelId) }),
    stringify: (p) => p,
  },
  validateSearch: BusinessSearch,
  component: BusinessRoute,
})

function BusinessRoute() {
  const { companyId } = Route.useParams()
  return (
    <BusinessModelPage explore={(table) => <ExploreLink companyId={companyId} table={table} />} />
  )
}

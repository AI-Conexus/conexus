import { LakeTableId } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { LakeDetail } from '../../../../hub/copies/components/lake-detail.tsx'
import { LakeTableSearch } from '../../../../hub/copies/utils/search.ts'
import { ExploreLink } from '../../../../hub/explorer/components/explore-link.tsx'
import { idOrNotFound } from '../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId/data/lake/$tableId')({
  staticData: { place: 'Dados' },
  params: {
    parse: (raw) => ({ tableId: idOrNotFound(LakeTableId, raw.tableId) }),
    stringify: (p) => p,
  },
  validateSearch: LakeTableSearch,
  component: LakeRoute,
})

function LakeRoute() {
  const { companyId } = Route.useParams()
  return <LakeDetail explore={(table) => <ExploreLink companyId={companyId} table={table} />} />
}

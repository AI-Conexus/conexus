import { LakeTableName } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { ExploreLink } from '../../../../hub/explorer/components/explore-link.tsx'
import { TreatedTablePage } from '../../../../hub/treatment/components/treated-table.tsx'
import { TreatedSearch } from '../../../../hub/treatment/utils/tabs.ts'
import { idOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId/data/treated/$name')({
  staticData: { place: i18n.t('copies:title') },
  params: {
    parse: (raw) => ({ name: idOrNotFound(LakeTableName, raw.name) }),
    stringify: (p) => p,
  },
  validateSearch: TreatedSearch,
  component: TreatedRoute,
})

function TreatedRoute() {
  const { companyId } = Route.useParams()
  return (
    <TreatedTablePage explore={(table) => <ExploreLink companyId={companyId} table={table} />} />
  )
}

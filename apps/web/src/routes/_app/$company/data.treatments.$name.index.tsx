import { LakeTableName } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { TreatmentPage } from '../../../features/transformation/components/treatment-page.tsx'
import { idOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { TableSearch } from '../../../platform/table-search.ts'

// One treatment, by the Ouro table's whole SQL name, on its SQL, Origem e linhagem or Execuções
// tab (#2193).
export const Route = createFileRoute('/_app/$company/data/treatments/$name/')({
  staticData: { place: i18n.t('common:nav.treatments') },
  params: {
    parse: (raw) => ({ name: idOrNotFound(LakeTableName, raw.name) }),
    stringify: (p) => p,
  },
  validateSearch: TableSearch,
  component: TreatmentRoute,
})

function TreatmentRoute() {
  const { companyId } = Route.useRouteContext()
  const { name } = Route.useParams()
  return <TreatmentPage companyId={companyId} name={name} />
}

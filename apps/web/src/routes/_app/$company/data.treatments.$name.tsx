import { LakeTableName } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { TreatmentPage } from '../../../hub/treatment/components/treatment-page.tsx'
import { idOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'

// One treatment and its proposal, by the Ouro table's whole SQL name (#2193).
export const Route = createFileRoute('/_app/$company/data/treatments/$name')({
  staticData: { place: i18n.t('common:nav.treatments') },
  params: {
    parse: (raw) => ({ name: idOrNotFound(LakeTableName, raw.name) }),
    stringify: (p) => p,
  },
  component: TreatmentRoute,
})

function TreatmentRoute() {
  const { companyId } = Route.useRouteContext()
  const { name } = Route.useParams()
  return <TreatmentPage companyId={companyId} name={name} />
}

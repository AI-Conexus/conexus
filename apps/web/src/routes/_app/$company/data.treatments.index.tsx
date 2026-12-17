import { createFileRoute } from '@tanstack/react-router'
import { Treatments } from '../../../hub/treatment/components/treatments.tsx'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/treatments/')({
  staticData: { place: i18n.t('common:nav.treatments') },
  component: TreatmentsRoute,
})

function TreatmentsRoute() {
  const { companyId } = Route.useRouteContext()
  return <Treatments companyId={companyId} />
}

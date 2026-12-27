import { createFileRoute } from '@tanstack/react-router'
import { treatedTablesQuery } from '../../../features/transformation/api/queries.ts'
import { Treatments } from '../../../features/transformation/components/treatments.tsx'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/treatments/')({
  staticData: { place: i18n.t('common:nav.treatments') },
  // The rows are read before the page draws, so the router's one scroll to the address's hash finds the row.
  loader: async ({ context }) => {
    if (!context.may.proposeTreatment) return
    await context.queryClient.prefetchQuery(treatedTablesQuery(context.companyId))
  },
  component: TreatmentsRoute,
})

function TreatmentsRoute() {
  const { companyId } = Route.useRouteContext()
  return <Treatments companyId={companyId} />
}

import { createFileRoute } from '@tanstack/react-router'
import { Explorer } from '../../../../hub/explorer/components/explorer.tsx'
import { ExplorerSearch } from '../../../../hub/explorer/utils/search.ts'
import { NewTreatment } from '../../../../hub/treatment/components/new-treatment.tsx'
import { i18n } from '../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId/data/explorer')({
  staticData: { place: i18n.t('copies:title') },
  validateSearch: ExplorerSearch,
  component: ExplorerRoute,
})

function ExplorerRoute() {
  const { companyId } = Route.useParams()
  const { table } = Route.useSearch()
  return (
    <Explorer
      companyId={companyId}
      table={table}
      treatmentButton={(button) => <NewTreatment companyId={companyId} {...button} />}
    />
  )
}

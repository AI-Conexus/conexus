import { createFileRoute } from '@tanstack/react-router'
import { Queries } from '../../../hub/queries/components/queries.tsx'
import { QueriesSearch } from '../../../hub/queries/utils/search.ts'
import { NewTreatment } from '../../../hub/treatment/components/new-treatment.tsx'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/queries')({
  staticData: { place: i18n.t('common:nav.queries'), sheet: 'fill' },
  validateSearch: QueriesSearch,
  component: QueriesRoute,
})

function QueriesRoute() {
  const { companyId } = Route.useRouteContext()
  const { table, saved } = Route.useSearch()
  return (
    <Queries
      companyId={companyId}
      table={table}
      saved={saved}
      treatmentButton={(button) => <NewTreatment companyId={companyId} {...button} />}
    />
  )
}

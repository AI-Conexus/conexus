import { createFileRoute } from '@tanstack/react-router'
import { Runs } from '../../../features/runs/components/runs.tsx'
import { RunsSearch } from '../../../features/runs/utils/search.ts'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/runs')({
  staticData: { place: i18n.t('common:nav.runs'), sheet: 'fill' },
  validateSearch: RunsSearch,
  component: RunsRoute,
})

function RunsRoute() {
  const { companyId } = Route.useRouteContext()
  return <Runs companyId={companyId} search={Route.useSearch()} />
}

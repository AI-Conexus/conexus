import { createFileRoute } from '@tanstack/react-router'
import { DataHome } from '../../../features/catalog/components/data-home.tsx'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/')({
  staticData: { place: i18n.t('copies:overview.title') },
  component: DataRoute,
})

function DataRoute() {
  const { companyId } = Route.useRouteContext()
  return <DataHome companyId={companyId} />
}

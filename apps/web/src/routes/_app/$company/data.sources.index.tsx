import { createFileRoute } from '@tanstack/react-router'
import { Sources } from '../../../hub/copies/components/sources.tsx'
import { i18n } from '../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/$company/data/sources/')({
  staticData: { place: i18n.t('common:nav.sources') },
  component: SourcesRoute,
})

function SourcesRoute() {
  const { companyId } = Route.useRouteContext()
  return <Sources companyId={companyId} />
}

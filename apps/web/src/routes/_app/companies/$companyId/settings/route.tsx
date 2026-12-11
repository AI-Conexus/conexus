import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet, useMatches, useRouter } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { SettingsIndex } from '../../../../../components/layouts/settings-index.tsx'
import { PageHeader } from '../../../../../components/page-header.tsx'
import { companyQuery } from '../../../../../hub/identity/api/queries.ts'
import { useSettingsSections } from '../../../../../hub/identity/hooks/use-settings-sections.ts'

const INDEX = '/_app/companies/$companyId/settings/'

// Configurações sits in the company's frame: its index is the panel the company route draws.
export const Route = createFileRoute('/_app/companies/$companyId/settings')({
  component: SettingsPage,
})

/**
 * A section that opened, under its label as the page's title with its summary. The index route,
 * only reached on a phone, shows the index itself as a list (web W32). Anything else that takes the
 * content, a not-found or a failure, stands alone in it (web W17, W34).
 */
function SettingsPage() {
  const { t } = useTranslation('common')
  const { companyId } = Route.useParams()
  const { company } = useSuspenseQuery(companyQuery(companyId)).data
  const sections = useSettingsSections(companyId)
  const { routesById } = useRouter()
  const opened = useMatches({
    select: (matches) => {
      const leaf = matches.at(-1)
      return leaf?.status === 'success' ? leaf.routeId : undefined
    },
  })
  const section = opened && routesById[opened]?.options.staticData?.section
  if (opened === INDEX) {
    return (
      <>
        <PageHeader className="mb-lg" title={t('nav.settings')} />
        <SettingsIndex sections={sections} groupName={company.name} loose={[]} />
      </>
    )
  }
  if (!section) return <Outlet />
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-xl">
      <PageHeader
        level="settings"
        title={section.label}
        description={<p className="text-text-2">{section.summary}</p>}
      />
      <Outlet />
    </div>
  )
}

import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { PreparationCard } from '../../../features/identity/components/preparation-card.tsx'
import { accountsQuery } from '../../../features/model-accounts/api/queries.ts'
import { Home } from '../../../features/projects/components/home.tsx'
import { MyAppsBlock } from '../../../features/projects/components/my-apps-block.tsx'
import { ProjectsBlock } from '../../../features/projects/components/projects-block.tsx'
import { greetingOf } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'

/** What the company still needs, for whoever invites people (an owner or an administrator). */
function Preparation() {
  const { companyId } = Route.useRouteContext()
  const accounts = useQuery(accountsQuery(companyId))
  if (accounts.data === undefined) return null
  return <PreparationCard companyId={companyId} companyAccounts={accounts.data.company.length} />
}

function HomePage() {
  const { companyId } = Route.useRouteContext()
  const { mayInvite, may, person } = Route.useRouteContext()
  return (
    <Home
      aside={mayInvite ? <Preparation /> : undefined}
      title={greetingOf(new Date(), person.name)}
      start={
        may.build ? (
          <ProjectsBlock companyId={companyId} creates />
        ) : (
          <MyAppsBlock companyId={companyId} />
        )
      }
    />
  )
}

export const Route = createFileRoute('/_app/$company/')({
  staticData: { place: i18n.t('common:nav.home') },
  component: HomePage,
})

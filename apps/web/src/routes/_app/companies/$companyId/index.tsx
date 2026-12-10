import { useQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { PreparationCard } from '../../../../hub/identity/preparation-card.tsx'
import { accountsQuery } from '../../../../hub/model-accounts/queries.ts'
import { Home } from '../../../../hub/projects/home.tsx'
import { MyAppsBlock } from '../../../../hub/projects/my-apps-block.tsx'
import { ProjectsBlock } from '../../../../hub/projects/projects-block.tsx'
import { greetingOf } from '../../../../platform/dates.ts'

/** What the company still needs, for whoever invites people (an owner or an administrator). */
function Preparation() {
  const { companyId } = Route.useParams()
  const accounts = useQuery(accountsQuery(companyId))
  if (accounts.data === undefined) return null
  return <PreparationCard companyId={companyId} companyAccounts={accounts.data.company.length} />
}

function HomePage() {
  const { companyId } = Route.useParams()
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

export const Route = createFileRoute('/_app/companies/$companyId/')({
  staticData: { place: 'Início' },
  component: HomePage,
})

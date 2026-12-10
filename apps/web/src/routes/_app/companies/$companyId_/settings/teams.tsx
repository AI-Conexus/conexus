import { createFileRoute, useRouter } from '@tanstack/react-router'
import { NetworkIcon } from 'lucide-react'
import { ReadFailure } from '../../../../../components/states.tsx'
import { companyQuery, everyMemberQuery } from '../../../../../hub/identity/api/queries.ts'
import { teamsQuery } from '../../../../../hub/identity/api/team-queries.ts'
import { TEAMS_TEXT, Teams, TeamsPending } from '../../../../../hub/identity/components/teams.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/teams')({
  staticData: {
    section: {
      group: 'company',
      label: 'Grupos',
      icon: NetworkIcon,
      summary: 'Pessoas juntas por área, para dar acesso de uma vez.',
      order: 21,
      keywords: ['grupo', 'time', 'equipe', 'área', 'setor'],
    },
  },
  loader: async ({ context, params }) => {
    const { queryClient } = context
    const { may } = await readOrNotFound(queryClient.query(companyQuery(params.companyId)))
    await readOrNotFound(
      Promise.all([
        queryClient.query(teamsQuery(params.companyId)),
        // Only who manages the groups picks people to put in one.
        ...(may.manageTeams ? [queryClient.query(everyMemberQuery(params.companyId))] : []),
      ]),
    )
  },
  pendingComponent: TeamsPending,
  errorComponent: TeamsFailure,
  component: Teams,
})

/** The groups could not be read: the page's own sentence and a way to read again. */
function TeamsFailure({ reset }: { reset: () => void }) {
  const router = useRouter()
  return (
    <ReadFailure text={TEAMS_TEXT.failed} onRetry={() => void router.invalidate().then(reset)} />
  )
}

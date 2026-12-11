import { createFileRoute, useRouter } from '@tanstack/react-router'
import { NetworkIcon } from 'lucide-react'
import { ReadFailure } from '../../../../../components/states.tsx'
import { companyQuery, everyMemberQuery } from '../../../../../hub/identity/api/queries.ts'
import { teamsQuery } from '../../../../../hub/identity/api/team-queries.ts'
import { TEAMS_TEXT, Teams, TeamsPending } from '../../../../../hub/identity/components/teams.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/settings/teams')({
  staticData: {
    section: {
      group: 'company',
      label: i18n.t('identity:teams.title'),
      icon: NetworkIcon,
      summary: i18n.t('identity:teams.text'),
      order: 21,
      keywords: ['grupo', 'time', 'equipe', i18n.t('identity:teams.keywordArea'), 'setor'],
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

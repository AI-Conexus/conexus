import { createFileRoute } from '@tanstack/react-router'
import {
  everyMemberQuery,
  libraryInvitationsQuery,
} from '../../../../../hub/identity/api/queries.ts'
import { WelcomeTeam } from '../../../../../hub/identity/components/welcome-team.tsx'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

export const Route = createFileRoute('/_app/companies/$companyId_/welcome/team')({
  staticData: { place: i18n.t('identity:welcomeTeam.title'), step: 3 },
  loader: async ({ context, params }) => {
    const { queryClient } = context
    await readOrNotFound(
      Promise.all([
        queryClient.query(everyMemberQuery(params.companyId)),
        queryClient.query(libraryInvitationsQuery(params.companyId)),
      ]),
    )
  },
  component: WelcomeTeam,
})

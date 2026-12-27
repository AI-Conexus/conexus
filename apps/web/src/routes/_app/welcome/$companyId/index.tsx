import { createFileRoute, redirect } from '@tanstack/react-router'
import {
  everyMemberQuery,
  libraryInvitationsQuery,
} from '../../../../features/identity/api/queries.ts'
import { preparationOf } from '../../../../features/identity/utils/preparation.ts'
import { accountsQuery } from '../../../../features/model-accounts/api/queries.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'

// The first entry opens on the step still missing; with every step done, the last. The steps'
// frame already sent a company without its nickname to step 1.
export const Route = createFileRoute('/_app/welcome/$companyId/')({
  beforeLoad: async ({ context, params }) => {
    const { queryClient } = context
    const [accounts, members, invitations] = await readOrNotFound(
      Promise.all([
        queryClient.query(accountsQuery(params.companyId)),
        queryClient.query(everyMemberQuery(params.companyId)),
        queryClient.query(libraryInvitationsQuery(params.companyId)),
      ]),
    )
    const done = preparationOf({
      companyAccounts: accounts.company.length,
      members,
      invitations,
    })
    if (!done.modelAccount) {
      throw redirect({ to: '/welcome/$companyId/model-account', params, replace: true })
    }
    if (!done.team) {
      throw redirect({ to: '/welcome/$companyId/team', params, replace: true })
    }
    throw redirect({ to: '/companies/$companyId', params, replace: true })
  },
})

import { createFileRoute, redirect } from '@tanstack/react-router'
import {
  everyMemberQuery,
  libraryInvitationsQuery,
} from '../../../../../hub/identity/api/queries.ts'
import { preparationOf } from '../../../../../hub/identity/utils/preparation.ts'
import { accountsQuery } from '../../../../../hub/model-accounts/api/queries.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'

// The first entry opens on the step still missing; with every step done, the last. The steps'
// frame already sent a company without its nickname to step 1.
export const Route = createFileRoute('/_app/companies/$companyId_/welcome/')({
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
      throw redirect({ to: '/companies/$companyId/welcome/model-account', params, replace: true })
    }
    if (!done.team) {
      throw redirect({ to: '/companies/$companyId/welcome/team', params, replace: true })
    }
    throw redirect({ to: '/companies/$companyId', params, replace: true })
  },
})

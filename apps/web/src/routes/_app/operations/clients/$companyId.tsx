import { CompanyId, InvitationId, listInvitations, listMembers } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { invitationsQuery, membersQuery } from '../../../../features/identity/api/queries.ts'
import { kindsQuery } from '../../../../features/model-accounts/api/queries.ts'
import { AccountKinds } from '../../../../features/model-accounts/components/account-kinds.tsx'
import {
  companyLakeQuery,
  operatedCompanyQuery,
} from '../../../../features/operations/api/queries.ts'
import { CompanyPage } from '../../../../features/operations/components/company-page.tsx'
import { idOrNotFound, readOrFirstPage, readOrNotFound } from '../../../../lib/hub.ts'
import { i18n } from '../../../../lib/i18n.ts'

function CompanyPageWithKinds() {
  return <CompanyPage kinds={<AccountKinds />} />
}

export const Route = createFileRoute('/_app/operations/clients/$companyId')({
  staticData: { place: i18n.t('operations:client') },
  // The owner invitation whose address the provider refused at registration.
  validateSearch: z.object({
    convite: InvitationId.optional().catch(undefined),
    members: listMembers.input.query.shape.page.catch(undefined),
    invitations: listInvitations.input.query.shape.page.catch(undefined),
  }),
  loaderDeps: ({ search }) => ({ members: search.members, invitations: search.invitations }),
  params: {
    parse: (raw) => ({ companyId: idOrNotFound(CompanyId, raw.companyId) }),
    stringify: (p) => p,
  },
  loader: async ({ context, params, deps, location }) => {
    const { queryClient } = context
    const { client: company } = await readOrNotFound(
      queryClient.query(operatedCompanyQuery(params.companyId)),
    )
    if (company.state.kind === 'DELETING') return
    // The lake's own read, not waited for: the block shows its skeleton until AWS's answer comes
    // back, and says so when it fails; the page stands either way (QA of PR 1248, finding 1).
    void queryClient.prefetchQuery(companyLakeQuery(params.companyId))
    if (company.state.kind !== 'ACTIVE') return
    await readOrFirstPage(
      Promise.all([
        queryClient.query(kindsQuery(params.companyId)),
        queryClient.query(membersQuery(params.companyId, deps.members)),
        queryClient.query(invitationsQuery(params.companyId, deps.invitations)),
      ]),
      location.search,
      'members',
      'invitations',
    )
  },
  component: CompanyPageWithKinds,
})

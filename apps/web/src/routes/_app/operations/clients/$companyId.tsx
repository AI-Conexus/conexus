import { CompanyId, InvitationId, listInvitations, listMembers } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { invitationsQuery, membersQuery } from '../../../../hub/identity/queries.ts'
import { AccountKinds } from '../../../../hub/model-accounts/account-kinds.tsx'
import { kindsQuery } from '../../../../hub/model-accounts/queries.ts'
import { Client } from '../../../../hub/operations/client.tsx'
import { clientLakeQuery, clientQuery } from '../../../../hub/operations/queries.ts'
import { idOrNotFound, readOrNotFound } from '../../../../platform/hub.ts'

function ClientWithKinds() {
  return <Client kinds={<AccountKinds />} />
}

export const Route = createFileRoute('/_app/operations/clients/$companyId')({
  staticData: { place: 'Cliente' },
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
  loader: async ({ context, params, deps }) => {
    const { queryClient } = context
    const { client } = await readOrNotFound(queryClient.query(clientQuery(params.companyId)))
    if (client.state.kind === 'DELETING') return
    // The lake's own read, not waited for: the block shows its skeleton until AWS's answer comes
    // back, and says so when it fails; the page stands either way (QA of PR 1248, finding 1).
    void queryClient.prefetchQuery(clientLakeQuery(params.companyId))
    if (client.state.kind !== 'ACTIVE') return
    await readOrNotFound(
      Promise.all([
        queryClient.query(kindsQuery(params.companyId)),
        queryClient.query(membersQuery(params.companyId, deps.members)),
        queryClient.query(invitationsQuery(params.companyId, deps.invitations)),
      ]),
    )
  },
  component: ClientWithKinds,
})

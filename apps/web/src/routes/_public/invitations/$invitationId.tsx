import { InvitationId } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { receivedInvitationQuery } from '../../../features/identity/api/queries.ts'
import {
  InvitationEntry,
  InvitationNotFound,
} from '../../../features/identity/components/invitation.tsx'
import { idOrNotFound, readOrNotFound } from '../../../platform/hub.ts'

export const Route = createFileRoute('/_public/invitations/$invitationId')({
  params: {
    parse: (raw) => ({ invitationId: idOrNotFound(InvitationId, raw.invitationId) }),
    stringify: (params) => params,
  },
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.fetchQuery(receivedInvitationQuery(params.invitationId))),
  component: InvitationEntry,
  notFoundComponent: InvitationNotFound,
})

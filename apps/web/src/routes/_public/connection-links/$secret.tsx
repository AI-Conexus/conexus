import { createFileRoute } from '@tanstack/react-router'
import { connectionLinkQuery } from '../../../features/connectors/api/queries.ts'
import { LinkGone, LinkPage } from '../../../features/connectors/components/link-page.tsx'
import { readOrNotFound } from '../../../platform/hub.ts'

export const Route = createFileRoute('/_public/connection-links/$secret')({
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.fetchQuery(connectionLinkQuery(params.secret))),
  component: LinkPage,
  notFoundComponent: LinkGone,
})

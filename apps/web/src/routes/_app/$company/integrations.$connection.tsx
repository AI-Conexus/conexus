import { createFileRoute, redirect } from '@tanstack/react-router'

// The address from before the connectors moved to Fontes; a slug or an id, read by the page it leads to.
export const Route = createFileRoute('/_app/$company/integrations/$connection')({
  beforeLoad: ({ params, location }) => {
    const href = location.href.replace('/integrations/', '/data/sources/')
    throw redirect({ href, replace: true, params })
  },
})

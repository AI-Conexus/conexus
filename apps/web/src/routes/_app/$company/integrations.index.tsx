import { createFileRoute, redirect } from '@tanstack/react-router'

// The address from before the connectors moved to Fontes: saved links and old messages keep working.
export const Route = createFileRoute('/_app/$company/integrations/')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/$company/data/sources', params, replace: true })
  },
})

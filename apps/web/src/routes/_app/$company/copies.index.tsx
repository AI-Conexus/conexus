import { createFileRoute, redirect } from '@tanstack/react-router'

// The page of the copies is Dados now (Dados, parte 1): the old address leads there.
export const Route = createFileRoute('/_app/$company/copies/')({
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/$company/data', params, replace: true })
  },
})

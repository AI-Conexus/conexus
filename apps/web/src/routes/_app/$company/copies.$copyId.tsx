import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/_app/$company/copies/$copyId')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/$company/data',
      params: { company: params.company },
      replace: true,
    })
  },
})

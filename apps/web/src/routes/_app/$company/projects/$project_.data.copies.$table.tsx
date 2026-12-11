import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/_app/$company/projects/$project_/data/copies/$table')({
  beforeLoad: ({ params }) => {
    throw redirect({
      to: '/$company/projects/$project/data',
      params: { company: params.company, project: params.project },
      replace: true,
    })
  },
})

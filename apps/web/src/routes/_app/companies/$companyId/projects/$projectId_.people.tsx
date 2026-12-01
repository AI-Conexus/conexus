import { createFileRoute } from '@tanstack/react-router'
import { PeopleInProject, projectParams, projectQuery } from '../../../../../hub/projects/public.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'

// Like Quem usa o app, a page of its own beside the Construir's workbench.
export const Route = createFileRoute('/_app/companies/$companyId/projects/$projectId_/people')({
  staticData: { place: 'Pessoas no Projeto' },
  params: projectParams,
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.query(projectQuery(params.companyId, params.projectId))),
  component: PeoplePage,
})

function PeoplePage() {
  const { companyId, projectId } = Route.useParams()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-xl">
      <PeopleInProject companyId={companyId} projectId={projectId} />
    </div>
  )
}

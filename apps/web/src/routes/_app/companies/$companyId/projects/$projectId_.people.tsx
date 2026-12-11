import { createFileRoute } from '@tanstack/react-router'
import { projectQuery } from '../../../../../hub/projects/api/queries.ts'
import { PeopleInProject } from '../../../../../hub/projects/components/project-people.tsx'
import { projectParams } from '../../../../../hub/projects/utils/params.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

// Like Quem usa o app, a page of its own beside the Construir's workbench.
export const Route = createFileRoute('/_app/companies/$companyId/projects/$projectId_/people')({
  staticData: { place: i18n.t('projects:people.title') },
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

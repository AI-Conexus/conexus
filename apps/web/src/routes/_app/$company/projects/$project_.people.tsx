import { createFileRoute } from '@tanstack/react-router'
import { projectQuery } from '../../../../features/projects/api/queries.ts'
import { PeopleInProject } from '../../../../features/projects/components/project-people.tsx'
import { projectEntry } from '../../../../features/projects/utils/params.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

// Like Quem usa o app, a page of its own beside the Construir's workbench.
export const Route = createFileRoute('/_app/$company/projects/$project_/people')({
  staticData: { place: i18n.t('projects:people.title'), sheet: 'fill' },
  ...projectEntry,
  loader: ({ context }) =>
    readOrNotFound(context.queryClient.query(projectQuery(context.companyId, context.projectId))),
  component: PeoplePage,
})

function PeoplePage() {
  const { companyId, projectId } = Route.useRouteContext()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-xl">
      <PeopleInProject companyId={companyId} projectId={projectId} />
    </div>
  )
}

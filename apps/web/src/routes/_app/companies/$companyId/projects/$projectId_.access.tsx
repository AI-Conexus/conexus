import { createFileRoute } from '@tanstack/react-router'
import { projectQuery } from '../../../../../hub/projects/api/queries.ts'
import { Access } from '../../../../../hub/projects/components/access.tsx'
import { projectParams } from '../../../../../hub/projects/utils/params.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

// Like Sobre, a page of its own beside the Construir's workbench.
export const Route = createFileRoute('/_app/companies/$companyId/projects/$projectId_/access')({
  staticData: { place: i18n.t('projects:whoUsesApp') },
  params: projectParams,
  loader: ({ context, params }) =>
    readOrNotFound(context.queryClient.query(projectQuery(params.companyId, params.projectId))),
  component: AccessPage,
})

function AccessPage() {
  const { companyId, projectId } = Route.useParams()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-xl">
      <Access companyId={companyId} projectId={projectId} />
    </div>
  )
}

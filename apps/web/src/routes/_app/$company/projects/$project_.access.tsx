import { createFileRoute } from '@tanstack/react-router'
import { OwnMargin } from '../../../../components/layouts/hub-layout.tsx'
import { projectQuery } from '../../../../hub/projects/api/queries.ts'
import { Access } from '../../../../hub/projects/components/access.tsx'
import { projectEntry } from '../../../../hub/projects/utils/params.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

// Like Sobre, a page of its own beside the Construir's workbench.
export const Route = createFileRoute('/_app/$company/projects/$project_/access')({
  staticData: { place: i18n.t('projects:whoUsesApp'), sheet: 'fill' },
  ...projectEntry,
  loader: ({ context }) =>
    readOrNotFound(context.queryClient.query(projectQuery(context.companyId, context.projectId))),
  component: AccessPage,
})

function AccessPage() {
  const { companyId, projectId } = Route.useRouteContext()
  return (
    <OwnMargin>
      <div className="min-h-0 flex-1 overflow-y-auto p-xl">
        <Access companyId={companyId} projectId={projectId} />
      </div>
    </OwnMargin>
  )
}

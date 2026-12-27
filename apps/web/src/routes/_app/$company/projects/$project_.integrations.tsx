import { createFileRoute } from '@tanstack/react-router'
import { RouteReadFailure } from '../../../../components/states.tsx'
import {
  connectionsQuery,
  projectConnectionsQuery,
} from '../../../../features/connectors/api/queries.ts'
import { projectQuery } from '../../../../features/projects/api/queries.ts'
import { ProjectIntegrations } from '../../../../features/projects/components/project-integrations.tsx'
import { projectEntry } from '../../../../features/projects/utils/params.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

// Like Sobre and Quem usa o app, a page of its own beside the Construir's workbench.
export const Route = createFileRoute('/_app/$company/projects/$project_/integrations')({
  staticData: { place: i18n.t('projects:rail.integrations'), sheet: 'fill' },
  ...projectEntry,
  // The page's three reads, started together: the Projeto, what it reads, and the company's list.
  loader: ({ context }) => {
    const { queryClient } = context
    const { companyId, projectId } = context
    return readOrNotFound(
      Promise.all([
        queryClient.query(projectQuery(companyId, projectId)),
        queryClient.query(projectConnectionsQuery(companyId, projectId)),
        queryClient.query(connectionsQuery(companyId)),
      ]),
    )
  },
  errorComponent: RouteReadFailure,
  component: IntegrationsPage,
})

function IntegrationsPage() {
  const { companyId, projectId } = Route.useRouteContext()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-xl">
      <ProjectIntegrations companyId={companyId} projectId={projectId} />
    </div>
  )
}

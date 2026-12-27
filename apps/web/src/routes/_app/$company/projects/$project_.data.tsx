import { createFileRoute, Outlet } from '@tanstack/react-router'
import { RouteReadFailure } from '../../../../components/states.tsx'
import { appTablesQuery } from '../../../../features/apps/api/queries.ts'
import { DataPage } from '../../../../features/apps/components/data.tsx'
import { projectEntry } from '../../../../features/projects/utils/params.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

/** A list read this recently is not read again when the person moves between its tables. */
const LIST_FRESH_MS = 30_000

// The Dados page of a Projeto's app, beside the Construir's workbench: its list of tables, with a
// table's rows in the child route.
export const Route = createFileRoute('/_app/$company/projects/$project_/data')({
  staticData: { place: i18n.t('projects:rail.data'), sheet: 'fill' },
  ...projectEntry,
  // The one read: a 404 of it is a Projeto, or a person, the page is not for; the rail reads the Projeto.
  loader: ({ context }) =>
    readOrNotFound(
      context.queryClient.fetchQuery({
        ...appTablesQuery(context.companyId, context.projectId),
        staleTime: LIST_FRESH_MS,
      }),
    ),
  errorComponent: RouteReadFailure,
  component: Data,
})

function Data() {
  const { companyId, projectId } = Route.useRouteContext()
  return (
    <DataPage companyId={companyId} projectId={projectId}>
      <Outlet />
    </DataPage>
  )
}

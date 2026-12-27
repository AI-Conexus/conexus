import { listAppRows } from '@conexus/contracts'
import { createFileRoute } from '@tanstack/react-router'
import { Loading, NotFound } from '../../../../components/states.tsx'
import { appRowsQuery } from '../../../../features/apps/api/queries.ts'
import { DataRows, RowsFailure } from '../../../../features/apps/components/data-rows.tsx'
import { tableParams } from '../../../../features/apps/utils/params.ts'
import { readOrNotFound } from '../../../../platform/hub.ts'
import { i18n } from '../../../../platform/i18n.ts'

// A table's rows, a page at a time, the page in the address (web W18); each read is fresh (web W12).
export const Route = createFileRoute('/_app/$company/projects/$project_/data/$table')({
  staticData: { place: i18n.t('projects:rail.data'), sheet: 'fill' },
  params: tableParams,
  validateSearch: listAppRows.input.query.catch({}),
  loaderDeps: ({ search }) => ({ page: search.page }),
  loader: ({ context, params, deps }) =>
    readOrNotFound(
      context.queryClient.fetchQuery(
        appRowsQuery(context.companyId, context.projectId, params.table, deps.page),
      ),
    ),
  pendingComponent: Loading,
  errorComponent: RowsFailure,
  notFoundComponent: () => <NotFound />,
  component: Rows,
})

function Rows() {
  const { companyId, projectId } = Route.useRouteContext()
  const { table } = Route.useParams()
  const { page } = Route.useSearch()
  return <DataRows companyId={companyId} projectId={projectId} table={table} page={page} />
}

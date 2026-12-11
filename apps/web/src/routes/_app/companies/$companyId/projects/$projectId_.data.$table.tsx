import { listAppRows } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { Loading, NotFound } from '../../../../../components/states.tsx'
import { appRowsQuery } from '../../../../../hub/apps/api/queries.ts'
import { DataRows, RowsFailure } from '../../../../../hub/apps/components/data-rows.tsx'
import { tableParams } from '../../../../../hub/apps/utils/params.ts'
import { readOrNotFound } from '../../../../../platform/hub.ts'
import { i18n } from '../../../../../platform/i18n.ts'

// A table's rows, a page at a time, the page in the address (web W18); each read is fresh (web W12).
export const Route = createFileRoute('/_app/companies/$companyId/projects/$projectId_/data/$table')(
  {
    staticData: { place: i18n.t('projects:rail.data') },
    params: tableParams,
    validateSearch: listAppRows.input.query.catch({}),
    loaderDeps: ({ search }) => ({ page: search.page }),
    loader: ({ context, params, deps }) =>
      readOrNotFound(
        context.queryClient.fetchQuery(
          appRowsQuery(params.companyId, params.projectId, params.table, deps.page),
        ),
      ),
    pendingComponent: Loading,
    errorComponent: RowsFailure,
    notFoundComponent: () => <NotFound />,
    component: Rows,
  },
)

function Rows() {
  const { companyId, projectId, table } = Route.useParams()
  const { page } = Route.useSearch()
  return <DataRows companyId={companyId} projectId={projectId} table={table} page={page} />
}

import { LakeTableId } from '@conexus/hub-api'
import { createFileRoute, notFound, redirect } from '@tanstack/react-router'
import { lakeTablesListQuery } from '../../../hub/copies/api/lake-queries.ts'
import { idOrNotFound } from '../../../platform/hub.ts'
import { TableSearch } from '../../../platform/table-search.ts'

// The address of a Bronze table before #2136, by its id: it takes the address to the table's name.
export const Route = createFileRoute('/_app/$company/data/lake/$tableId')({
  params: {
    parse: (raw) => ({ tableId: idOrNotFound(LakeTableId, raw.tableId) }),
    stringify: (p) => p,
  },
  validateSearch: TableSearch,
  beforeLoad: async ({ context, params, search }) => {
    const tables = await context.queryClient.ensureQueryData(lakeTablesListQuery(context.companyId))
    const table = tables.find((one) => one.id === params.tableId)
    if (table === undefined) throw notFound()
    throw redirect({
      to: '/$company/data/$layer/$table',
      params: { company: params.company, layer: 'bronze', table: table.name },
      search,
      replace: true,
    })
  },
})

import { createFileRoute, redirect } from '@tanstack/react-router'
import { QueriesSearch } from '../../../hub/queries/utils/search.ts'

// The address the Explorer had (#1703) opens its place, Consultas, with the table it named.
export const Route = createFileRoute('/_app/$company/data/explorer')({
  validateSearch: QueriesSearch.pick({ table: true }),
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: '/$company/data/queries',
      params: { company: params.company },
      search: search.table === undefined ? {} : { table: search.table },
      replace: true,
    })
  },
})

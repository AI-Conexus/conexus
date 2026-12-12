import { LakeTableName } from '@conexus/hub-api'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { idOrNotFound } from '../../../platform/hub.ts'
import { TableSearch } from '../../../platform/table-search.ts'

// The address of a Prata table before #2136: the same name, under its layer.
export const Route = createFileRoute('/_app/$company/data/treated/$name')({
  params: {
    parse: (raw) => ({ name: idOrNotFound(LakeTableName, raw.name) }),
    stringify: (p) => p,
  },
  validateSearch: TableSearch,
  beforeLoad: ({ params, search }) => {
    throw redirect({
      to: '/$company/data/$layer/$table',
      params: { company: params.company, layer: 'silver', table: params.name },
      search,
      replace: true,
    })
  },
})

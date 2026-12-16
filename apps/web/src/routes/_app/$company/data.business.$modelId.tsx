import { TreatmentModelId } from '@conexus/hub-api'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { treatmentModelQuery } from '../../../hub/treatment/api/queries.ts'
import { idOrNotFound, readOrNotFound } from '../../../platform/hub.ts'
import { TableSearch } from '../../../platform/table-search.ts'

// The address of an Ouro table before #2136, by the model's id: it takes the address to the table's name.
export const Route = createFileRoute('/_app/$company/data/business/$modelId')({
  params: {
    parse: (raw) => ({ modelId: idOrNotFound(TreatmentModelId, raw.modelId) }),
    stringify: (p) => p,
  },
  validateSearch: TableSearch,
  beforeLoad: async ({ context, params, search }) => {
    const model = await readOrNotFound(
      context.queryClient.ensureQueryData(treatmentModelQuery(context.companyId, params.modelId)),
    )
    if (search.tab === 'sql' || search.tab === 'versions') {
      throw redirect({
        to: '/$company/data/treatments/$name',
        params: { company: params.company, name: model.name },
        replace: true,
      })
    }
    throw redirect({
      to: '/$company/data/$layer/$table',
      params: { company: params.company, layer: 'gold', table: model.name },
      search,
      replace: true,
    })
  },
})

import { LAKE_LAYERS, LakeTableName } from '@conexus/hub-api'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { z } from 'zod'
import { NotFound } from '../../../components/states.tsx'
import { lakeTableQuery } from '../../../hub/copies/api/lake-queries.ts'
import {
  MissingTable,
  TablePage,
  TableReadFailure,
} from '../../../hub/copies/components/table-page.tsx'
import { idOrNotFound, readOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { TableSearch } from '../../../platform/table-search.ts'

const Layer = z.enum(LAKE_LAYERS)

// One lake table, by its layer and its whole SQL name (#2136): every layer opens on the same
// page, on its rows (#2192), which fill the sheet edge to edge as the approved capture draws them.
export const Route = createFileRoute('/_app/$company/data/$layer/$table')({
  staticData: { place: i18n.t('copies:title'), sheet: 'fill' },
  params: {
    parse: (raw) => ({
      layer: idOrNotFound(Layer, raw.layer),
      table: idOrNotFound(LakeTableName, raw.table),
    }),
    stringify: (p) => p,
  },
  validateSearch: TableSearch,
  beforeLoad: ({ params, search }) => {
    // The Ouro page's SQL and Versões tabs of before #2193 live on the treatment's page now.
    if (params.layer === 'gold' && (search.tab === 'sql' || search.tab === 'versions')) {
      throw redirect({
        to: '/$company/data/treatments/$name',
        params: { company: params.company, name: params.table },
        replace: true,
      })
    }
  },
  // Whether the table exists for this person is read fresh (web W12).
  loader: ({ context, params }) =>
    readOrNotFound(
      context.queryClient.query(lakeTableQuery(context.companyId, params.layer, params.table)),
    ),
  // An address that names no layer or no table name is the page that does not exist, as any other.
  notFoundComponent: MissingPage,
  errorComponent: TableReadFailure,
  component: TablePage,
})

function MissingPage() {
  const { layer, table } = Route.useParams()
  const named = Layer.safeParse(layer).success && LakeTableName.safeParse(table).success
  return named ? <MissingTable /> : <NotFound />
}

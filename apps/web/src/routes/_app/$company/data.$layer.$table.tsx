import { LAKE_LAYERS, LakeTableName } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { LakeDetail } from '../../../hub/copies/components/lake-detail.tsx'
import { ExploreLink } from '../../../hub/explorer/components/explore-link.tsx'
import {
  BusinessModelPage,
  TreatedTablePage,
} from '../../../hub/treatment/components/treated-table.tsx'
import { idOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { TableSearch } from '../../../platform/table-search.ts'

const Layer = z.enum(LAKE_LAYERS)

// One lake table, by its layer and its whole SQL name (#2136): what the Prata and the Ouro pages
// and the Bronze one are told apart by is the layer, which the route reads once.
export const Route = createFileRoute('/_app/$company/data/$layer/$table')({
  staticData: { place: i18n.t('copies:title') },
  params: {
    parse: (raw) => ({
      layer: idOrNotFound(Layer, raw.layer),
      table: idOrNotFound(LakeTableName, raw.table),
    }),
    stringify: (p) => p,
  },
  validateSearch: TableSearch,
  component: TableRoute,
})

function TableRoute() {
  const { layer } = Route.useParams()
  const { companyId } = Route.useRouteContext()
  function explore(table: string) {
    return <ExploreLink companyId={companyId} table={table} />
  }
  switch (layer) {
    case 'bronze':
      return <LakeDetail explore={explore} />
    case 'silver':
      return <TreatedTablePage explore={explore} />
    case 'gold':
      return <BusinessModelPage explore={explore} />
    default:
      return layer satisfies never
  }
}

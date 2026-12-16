import { LAKE_LAYERS, LakeTableName } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'
import { TablePage } from '../../../hub/copies/components/table-page.tsx'
import { idOrNotFound } from '../../../platform/hub.ts'
import { i18n } from '../../../platform/i18n.ts'
import { TableSearch } from '../../../platform/table-search.ts'

const Layer = z.enum(LAKE_LAYERS)

// One lake table, by its layer and its whole SQL name (#2136): every layer opens on the same
// page, on its rows (#2192).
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
  component: TablePage,
})

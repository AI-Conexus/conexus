import { LakeTableId } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { LakeDetail } from '../../../../hub/copies/components/lake-detail.tsx'
import { LakeTableSearch } from '../../../../hub/copies/utils/search.ts'
import { idOrNotFound } from '../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId/data/lake/$tableId')({
  staticData: { place: 'Dados' },
  params: {
    parse: (raw) => ({ tableId: idOrNotFound(LakeTableId, raw.tableId) }),
    stringify: (p) => p,
  },
  validateSearch: LakeTableSearch,
  component: LakeDetail,
})

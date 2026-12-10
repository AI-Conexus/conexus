import { TreatmentModelId } from '@conexus/hub-api'
import { createFileRoute } from '@tanstack/react-router'
import { BusinessSearch } from '../../../../hub/treatment/tabs.ts'
import { BusinessModelPage } from '../../../../hub/treatment/treated-table.tsx'
import { idOrNotFound } from '../../../../platform/hub.ts'

export const Route = createFileRoute('/_app/companies/$companyId/data/business/$modelId')({
  staticData: { place: 'Dados' },
  params: {
    parse: (raw) => ({ modelId: idOrNotFound(TreatmentModelId, raw.modelId) }),
    stringify: (p) => p,
  },
  validateSearch: BusinessSearch,
  component: BusinessModelPage,
})

import type { CompanyId } from '@conexus/contracts'
import { readObservationalMemoryModels, setObservationalMemoryModel } from '@conexus/contracts'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'

export function observationalMemoryModelsQuery(companyId: CompanyId) {
  return hubQuery(readObservationalMemoryModels, { params: { companyId } })
}

export const setObservationalMemoryModelMutation = hubMutation(setObservationalMemoryModel)

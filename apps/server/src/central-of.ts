import type { CloudflareBridges } from './infra/cloudflare/cloudflare-bridges.ts'
import { bridgesOutside } from './modules/connectors/index.ts'
import { createLakes } from './modules/lakehouse/provisioning/index.ts'
import { deleteCompanyTreatments } from './modules/lakehouse/transformation/index.ts'
import { createOperations } from './platform/operations/index.ts'

/** The Operations Central, and the lakes it frees with a client's database (card L.13). */
export function centralOf(
  deps: Omit<Parameters<typeof createOperations>[0], 'outside' | 'deleteCompanyTreatments'> &
    Parameters<typeof createLakes>[0] & { bridges: CloudflareBridges | null },
) {
  const lakes = createLakes(deps)
  const bridges = bridgesOutside(deps)
  const outside = [deps.projects.companyDatabase, lakes.outside, bridges]
  return { lakes, operations: createOperations({ ...deps, outside, deleteCompanyTreatments }) }
}

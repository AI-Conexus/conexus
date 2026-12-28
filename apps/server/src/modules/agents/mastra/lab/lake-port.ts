import type { CompanyData } from '@conexus/contracts'
import type { LakePort } from '@conexus/evals'
import type { LabConfig } from '../../../../infra/config/lab.ts'
import type { Principal } from '../../../access/index.ts'
import { principalFor } from '../../../access/index.ts'
import type { DataContext } from '../../../data/index.ts'

export type CompanyDataOf = (principal: Principal, context: DataContext) => CompanyData

/** The route waits up to 30 s for a query; the call gives up a little after, as `hubLake` does. */
const DEADLINE_MS = 40_000

/**
 * The configured company's lake as the configured person asks it at the Explorer: the same door, marks, access and
 * Registro de dados row, with no HTTP between.
 */
export function labLakePort(data: CompanyDataOf, who: LabConfig): LakePort {
  const company = data(
    principalFor({
      ...{ consumer: 'assistant', ...who },
      ...{ place: { kind: 'COMPANY' }, choice: { kind: 'ANY' } },
    }),
    { thread: null, screen: 'EXPLORER' },
  )
  return {
    describe: () => company.describe({ signal: AbortSignal.timeout(DEADLINE_MS) }),
    read: (request) => company.read({ ...request, signal: AbortSignal.timeout(DEADLINE_MS) }),
  }
}

import type { FastifyInstance } from 'fastify'
import type { Database } from '../../infra/database/database.ts'
import type { IdentityPorts } from '../identity/index.ts'
import type { ProjectPorts } from '../projects/index.ts'
import type {
  CompanyAppRemoval,
  CompanyConversationRelease,
  CompanyTreatmentRemoval,
  OutsideResource,
} from './company-records.ts'
import { createCompanyRecords } from './company-records.ts'
import { registerCompanyRecordRoutes } from './routes.ts'

export type { CompanyConversationRelease, OutsideResource } from './company-records.ts'

/**
 * The Operations Central: Conexus's record of its companies, which reaches identity only through its
 * ports, so it could leave this program behind an API of the product (step 4.2, T4).
 */
export function createOperations(deps: {
  database: Database
  identity: IdentityPorts
  projects: ProjectPorts
  appRemoval: CompanyAppRemoval
  releaseConversations: CompanyConversationRelease
  deleteCompanyTreatments: CompanyTreatmentRemoval
  /** The company's database and its lake, which deleting the company frees (card L.13). */
  outside: readonly OutsideResource[]
}) {
  const companyRecords = createCompanyRecords(deps)
  return Object.freeze({
    routes: (app: FastifyInstance) =>
      registerCompanyRecordRoutes(app, { companyRecords, identity: deps.identity }),
  })
}

import type { FastifyInstance } from 'fastify'
import type { Database } from '../../infra/database/database.ts'
import type { ProjectPorts } from '../../modules/projects/index.ts'
import type { IdentityPorts } from '../identity/index.ts'
import type {
  CompanyAppRemoval,
  CompanyConversationRelease,
  CompanyTreatmentRemoval,
  OutsideResource,
} from './clients.ts'
import { createClients } from './clients.ts'
import { registerClientRoutes } from './routes.ts'

export type { CompanyConversationRelease, OutsideResource } from './clients.ts'

/**
 * The Operations Central: Conexus's record of its clients, which reaches identity only through its
 * ports, so it could leave this program behind an API of the product (step 4.2, T4).
 */
export function createOperations(deps: {
  database: Database
  identity: IdentityPorts
  projects: ProjectPorts
  appRemoval: CompanyAppRemoval
  releaseConversations: CompanyConversationRelease
  deleteCompanyTreatments: CompanyTreatmentRemoval
  /** The company's database and its lake, which deleting its client frees (card L.13). */
  outside: readonly OutsideResource[]
}) {
  const clients = createClients(deps)
  return Object.freeze({
    routes: (app: FastifyInstance) =>
      registerClientRoutes(app, { clients, identity: deps.identity }),
  })
}

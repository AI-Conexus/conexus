import { deleteSavedQuery, listSavedQueries, saveQuery } from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import { answer } from '../../infra/http/http.ts'
import type { IdentityPorts } from '../../platform/identity/index.ts'
import { serveMember } from '../../platform/identity/index.ts'
import type { SavedQueries } from './saved-queries.ts'

/** The saved queries: each contract declares who calls it, and the gate hands the service its door. */
export function registerSavedQueryRoutes(
  app: FastifyInstance,
  saved: SavedQueries,
  identity: Pick<IdentityPorts, 'commandAs' | 'readAs'>,
): void {
  serveMember(app, identity, listSavedQueries, async ({ door }) =>
    answer({ queries: await saved.list(door) }),
  )
  serveMember(app, identity, saveQuery, async ({ door, body }) =>
    answer(await saved.save(door, body)),
  )
  serveMember(app, identity, deleteSavedQuery, async ({ door, params }) => {
    await saved.remove(door, params.savedQueryId)
    return answer(undefined)
  })
}

import type { FastifyInstance } from 'fastify'
import { registerSavedQueryRoutes } from './routes.ts'
import type { Deps } from './saved-queries.ts'
import { createSavedQueries } from './saved-queries.ts'

/** The queries a person keeps in the Explorer (#1703): their routes. */
export function savedQueriesOf(deps: Deps) {
  const saved = createSavedQueries(deps)
  return Object.freeze({
    routes: (app: FastifyInstance) => registerSavedQueryRoutes(app, saved, deps.identity),
  })
}

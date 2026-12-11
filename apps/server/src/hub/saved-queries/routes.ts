import { deleteSavedQuery, listSavedQueries, saveQuery } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import { answer, serve } from '../../platform/http.ts'
import type { SavedQueries } from './saved-queries.ts'

/** The Explorer's saved queries: the person and the company are the session's. */
export function registerSavedQueryRoutes(app: FastifyInstance, saved: SavedQueries): void {
  serve(app, listSavedQueries, async ({ person, params }) => {
    const who = { personId: person.id, companyId: params.companyId }
    return answer({ queries: await saved.list(who) })
  })
  serve(app, saveQuery, async ({ person, params, body }) => {
    const who = { personId: person.id, companyId: params.companyId }
    return answer(await saved.save(who, body))
  })
  serve(app, deleteSavedQuery, async ({ person, params }) => {
    const who = { personId: person.id, companyId: params.companyId }
    await saved.remove(who, params.savedQueryId)
    return answer(undefined)
  })
}

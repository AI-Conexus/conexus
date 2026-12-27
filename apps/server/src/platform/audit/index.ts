import { listAdminEntries as listAdminEntriesContract } from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import { answer, serve } from '../../infra/http/http.ts'
import type { AuditDeps } from './read.ts'
import { listAdminEntries } from './read.ts'

export { recordAdmin, recordAfterLibrary } from './record.ts'

/** The administration record on the screens' routes: the owner reads who changed what. */
export function createAudit(deps: AuditDeps) {
  return {
    routes: (app: FastifyInstance) => {
      serve(app, listAdminEntriesContract, async ({ person, params, query }) =>
        answer(await listAdminEntries(deps, { ...params, personId: person.id, page: query.page })),
      )
    },
  }
}

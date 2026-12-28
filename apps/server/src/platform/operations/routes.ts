import {
  correctClient,
  deleteClient,
  getClient,
  listClients,
  registerClient,
} from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import { answer, serve } from '../../infra/http/http.ts'
import type { IdentityPorts } from '../identity/index.ts'
import type { CompanyRecords } from './company-records.ts'

/**
 * The owner's invitation leaves after the commit. A bounced address still answers the registered
 * company, so the operator lands on it and invites another e-mail; a provider that may not have sent
 * answers its failure, and a replay with the key sends again (code C37).
 */
export function registerCompanyRecordRoutes(
  app: FastifyInstance,
  deps: { companyRecords: CompanyRecords; identity: IdentityPorts },
): void {
  const { companyRecords, identity } = deps

  serve(app, listClients, async ({ person, query }) =>
    answer(await companyRecords.list(person, query.page)),
  )

  serve(app, getClient, async ({ person, params }) =>
    answer({ client: await companyRecords.get(person, params.companyId) }),
  )

  serve(app, registerClient, async ({ person, body, attemptKey, log, signal }) => {
    const made = await companyRecords.register({ person, ...body, attemptKey })
    if (made.created) {
      log.info({ companyId: made.record.companyId, personId: person.id }, 'CLIENT_REGISTERED')
    }
    const sent =
      made.mail === undefined
        ? undefined
        : await identity.mailOwnerInvitation({
            admitted: made.admitted,
            company: made.company,
            invitation: made.mail,
            signal,
          })
    return answer({ client: made.record, mailBounced: sent?.kind === 'BOUNCED' })
  })

  serve(app, deleteClient, async ({ person, params, body, log }) => {
    await companyRecords.remove({ person, ...params, ...body })
    log.info({ companyId: params.companyId, personId: person.id }, 'CLIENT_DELETED')
    return answer(undefined)
  })

  serve(app, correctClient, async ({ person, params, body, log }) => {
    const record = await companyRecords.correct({ person, ...params, ...body })
    log.info({ companyId: record.companyId, personId: person.id }, 'CLIENT_CORRECTED')
    return answer({ client: record })
  })
}

import type { CompanyData, CompanyId, PersonId } from '@conexus/contracts'
import {
  exportDataReads,
  listDataReads,
  listOwnQueries,
  listSourceReaders,
  readCompanyData,
} from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import { Failure } from '../../infra/failure.ts'
import { answer, serve } from '../../infra/http/http.ts'
import type { Principal } from '../../modules/access/index.ts'
import { principalFor } from '../../modules/access/index.ts'
import { serveMember } from '../../platform/identity/index.ts'
import type { ReadsDeps } from './reads.ts'
import {
  exportDataReads as exportReads,
  listOwnQueries as listQueries,
  listSourceReaders as listReaders,
  listDataReads as listReads,
} from './reads.ts'

/**
 * Thirty reads a minute for a person in a company, which an Explorer's clicks and runs stay under
 * (one every two seconds, a table or a query each); a script runs into it. Every read starts an
 * Athena query the company pays for, and the account's concurrent queries are every company's.
 */
const LAKE_READ_LIMIT = { max: 30, timeWindow: '1 minute' } as const

/** The person asking at a screen, as the company's Assistant would ask for them. */
function atTheScreen(companyId: CompanyId, personId: PersonId): Principal {
  return principalFor({
    ...{ consumer: 'assistant', companyId, personId },
    ...{ place: { kind: 'COMPANY' }, choice: { kind: 'ANY' } },
  })
}

/** The Registro de dados, each route admitting the person by `readDataReads` before it reads (S10), and the Explorer's read. */
export function registerDataReadRoutes(
  app: FastifyInstance,
  deps: ReadsDeps,
  data: (principal: Principal) => CompanyData,
): void {
  serve(app, listDataReads, async ({ person, params, query }) => {
    const { page, ...filters } = query
    return answer(await listReads(deps, { ...params, personId: person.id, filters, page }))
  })
  serve(app, listOwnQueries, async ({ person, params }) =>
    answer(await listQueries(deps, { ...params, personId: person.id })),
  )
  serveMember(app, deps.identity, listSourceReaders, async ({ door, params }) =>
    answer(await listReaders(deps, door.read, params)),
  )
  serve(app, exportDataReads, async ({ person, params, query }) => {
    const { from, to, ...filters } = query
    return answer(await exportReads(deps, { ...params, personId: person.id, filters, from, to }))
  })
  // The lake as the person asks it: the contract's own door, so the catalog, the record and the
  // engine's marks decide, never this route (S10).
  app.register(async (scope) => {
    scope.addHook(
      'onRequest',
      scope.rateLimit({
        ...LAKE_READ_LIMIT,
        keyGenerator: ({ signedIn, params }) =>
          `${signedIn?.person.id}:${typeof params === 'object' && params !== null && 'companyId' in params ? params.companyId : ''}`,
        errorResponseBuilder: () => new Failure('LAKE_READS_EXCEEDED'),
      }),
    )
    serve(scope, readCompanyData, async ({ person, params, body, signal }) => {
      const principal = atTheScreen(params.companyId, person.id)
      return answer(await data(principal).read({ ...body, signal }))
    })
  })
}

import type { CompanyData, CompanyId, PersonId } from '@conexus/hub-api'
import {
  describeCompanyData,
  exportDataReads,
  listDataReads,
  listOwnQueries,
  readCompanyData,
} from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import { Failure } from '../../platform/failure.ts'
import { answer, serve } from '../../platform/http.ts'
import type { Principal } from '../access/public.ts'
import { principalFor } from '../access/public.ts'
import type { ReadsDeps } from './reads.ts'
import {
  exportDataReads as exportReads,
  listOwnQueries as listQueries,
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

/** The Registro de dados, each route admitting the person by `readDataReads` before it reads (S10), and the Explorer's two. */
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
  serve(app, exportDataReads, async ({ person, params, query }) => {
    const { from, to, ...filters } = query
    return answer(await exportReads(deps, { ...params, personId: person.id, filters, from, to }))
  })
  // The lake as the person asks it: the contract's own door, so the catalog, the record and the
  // engine's marks decide, never these routes (S10). The catalog starts no query, so no limit holds it.
  serve(app, describeCompanyData, async ({ person, params, signal }) =>
    answer(await data(atTheScreen(params.companyId, person.id)).describe({ signal })),
  )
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

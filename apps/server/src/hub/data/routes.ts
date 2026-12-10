import type { CompanyData } from '@conexus/hub-api'
import { exportDataReads, listDataReads, readCompanyData } from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import { answer, serve } from '../../platform/http.ts'
import type { Principal } from '../access/public.ts'
import { principalFor } from '../access/public.ts'
import type { ReadsDeps } from './reads.ts'
import { exportDataReads as exportReads, listDataReads as listReads } from './reads.ts'

/** The Registro de dados: each route admits the person by `readDataReads` before it reads (S10). */
export function registerDataReadRoutes(
  app: FastifyInstance,
  deps: ReadsDeps,
  data: (principal: Principal) => CompanyData,
): void {
  serve(app, listDataReads, async ({ person, params, query }) => {
    const { page, ...filters } = query
    return answer(await listReads(deps, { ...params, personId: person.id, filters, page }))
  })
  serve(app, exportDataReads, async ({ person, params, query }) => {
    const { from, to, ...filters } = query
    return answer(await exportReads(deps, { ...params, personId: person.id, filters, from, to }))
  })
  // The lake as the person asks it, as the company's Assistant would: the contract's own door, so the
  // catalog, the record and the engine's marks decide, never this route (S10).
  serve(app, readCompanyData, async ({ person, params, body, signal }) => {
    const principal = principalFor({
      ...{ consumer: 'assistant', companyId: params.companyId, personId: person.id },
      ...{ place: { kind: 'COMPANY' }, choice: { kind: 'ANY' } },
    })
    return answer(await data(principal).read({ ...body, signal }))
  })
}

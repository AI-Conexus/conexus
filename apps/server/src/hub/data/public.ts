import type { CompanyData } from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import type { Principal } from '../../modules/access/index.ts'
import type { DataDeps } from './deps.ts'
import type { DataContext } from './recorded.ts'
import { recordedData, sourcesFor } from './recorded.ts'
import { registerDataReadRoutes } from './routes.ts'

export type { DataDeps, TurnBinding } from './deps.ts'
export type { LakeRead, ReadAccess } from './lake-view.ts'
export { readerAccessOf } from './lake-view.ts'
export { recordReadOf as recordRead } from './record.ts'
export type { DataContext } from './recorded.ts'

/** The screens' routes over the company's data: the Registro de dados, and the Explorer's catalog and reads. */
export function createDataReads(deps: DataDeps) {
  const data = createCompanyData(deps)
  return {
    routes: (app: FastifyInstance) =>
      registerDataReadRoutes(app, deps, (principal) =>
        data(principal, { thread: null, screen: 'EXPLORER' }),
      ),
  }
}

/** The access contract bound to who asks and where, as the access door's principal. */
export function createCompanyData(
  deps: DataDeps,
): (principal: Principal, context: DataContext) => CompanyData {
  return (principal, context) =>
    recordedData(deps, principal, context, sourcesFor(deps, principal, context), () => new Date())
}

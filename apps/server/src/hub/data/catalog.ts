import type { Described } from '@conexus/contracts'
import { Failure, logFailure } from '../../infra/failure.ts'
import type { Principal } from '../../modules/access/index.ts'
import type { DataDeps } from './deps.ts'
import { lakeViewOf } from './lake-view.ts'

/** What the place may use, as the access door lists it for the principal, and the lake tables the person reads. */
export async function catalogOf(
  deps: Pick<DataDeps, 'access' | 'log' | 'identity' | 'lake'>,
  principal: Principal,
): Promise<Described> {
  try {
    const view = await deps.access.viewOf(principal)
    const lake = await lakeViewOf(deps, principal)
    const tables = lake.tables.map(({ name: _name, ...table }) => table)
    return { kind: 'CATALOG', systems: [...view.list('system')], tables, dialect: 'TRINO' }
  } catch (error) {
    if (!(error instanceof Failure) || error.code !== 'DATABASE_UNAVAILABLE') throw error
    logFailure(deps.log, error, { companyId: principal.companyId }, 'DATA_CATALOG_FAILED')
    return { kind: 'CATALOG_UNAVAILABLE' }
  }
}

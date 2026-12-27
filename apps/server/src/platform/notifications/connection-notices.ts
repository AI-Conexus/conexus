import { randomUUID } from 'node:crypto'
import type { CompanyId, PersonId } from '@conexus/contracts'
import type { Database } from '../../infra/database/database.ts'
import { databaseFailure, memberScope } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { logFailure } from '../../infra/failure.ts'
import type { Fall } from '../../modules/connectors/index.ts'
import type { IdentityPorts } from '../identity/index.ts'
import { notification } from './schema.ts'

type Deps = {
  database: Database
  identity: Pick<IdentityPorts, 'membersAllowed'>
  log: FailureLog
}

/** Who manages the company's connections now. */
function managers(deps: Deps, companyId: CompanyId): Promise<readonly PersonId[]> {
  return deps.database.read({ kind: 'COMPANY', companyId, personId: null }, (tx) =>
    deps.identity.membersAllowed(tx, { companyId, action: 'manageConnections', locks: false }),
  )
}

/**
 * The notice of a connection that stopped working, one for each person who manages connections
 * (card #2424). The refusal that took it out of work calls this once; it never throws, since that
 * write has committed, and a failure is printed.
 */
export async function connectionRefused(deps: Deps, fall: Fall): Promise<void> {
  const { companyId, connectionId, at } = fall
  const fields = { companyId, connectionId }
  try {
    for (const personId of await managers(deps, companyId)) {
      await deps.database.command(memberScope({ companyId, personId }), (tx) =>
        tx.insert(notification).values({
          id: randomUUID(),
          companyId,
          personId,
          kind: 'CONNECTION_REFUSED',
          connectionId,
          runId: at.toISOString(),
          createdAt: at,
        }),
      )
      deps.log.info({ ...fields, kind: 'CONNECTION_REFUSED' }, 'NOTIFICATION_CREATED')
    }
  } catch (error) {
    logFailure(deps.log, databaseFailure(error), fields, 'CONNECTION_NOTICE_FAILED')
  }
}

import type { GrantTo } from '@conexus/hub-api'
import {
  getTableMoveReach,
  listDataGrants,
  setConnectionAccess,
  setLakeAccess,
} from '@conexus/hub-api'
import type { FastifyInstance } from 'fastify'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import { answer, serve } from '../../platform/http.ts'
import { serveMember } from '../identity/public.ts'
import type { DataGrantDeps } from './data-grants.ts'
import { dataGrantsOf } from './data-grants.ts'
import { moveReachOf } from './move-reach.ts'

function idsOf(to: GrantTo): Record<string, string> {
  switch (to.kind) {
    case 'COMPANY':
      return { to: to.kind }
    case 'TEAM':
      return { to: to.kind, teamId: to.teamId }
    case 'PERSON':
      return { to: to.kind, personId: to.personId }
    default:
      return to satisfies never
  }
}

/** A change refused because what it was made from changed or left meanwhile leaves one line with the code. */
async function logged(log: FailureLog, fields: Record<string, string>, work: () => Promise<void>) {
  try {
    await work()
  } catch (error) {
    if (
      error instanceof Failure &&
      (error.code.startsWith('DATA_GRANT_') || error.code === 'WRITE_STALE')
    )
      log.info({ ...fields, code: error.code }, 'DATA_GRANT_REFUSED')
    throw error
  }
  log.info(fields, 'DATA_GRANT_SET')
  return answer(undefined)
}

/** Settings > Acessos: who uses which connection, tool and table (card of step C, U3). */
export function registerDataGrantRoutes(app: FastifyInstance, deps: DataGrantDeps) {
  const grants = dataGrantsOf(deps)
  serve(app, setConnectionAccess, ({ person, params, body, log }) => {
    const who = { personId: person.id, companyId: params.companyId }
    const fields = { ...params, by: person.id, ...idsOf(body.to), connectionId: body.connectionId }
    return logged(log, fields, () => grants.setConnection(who, body))
  })
  serve(app, setLakeAccess, ({ person, params, body, log }) => {
    const who = { personId: person.id, companyId: params.companyId }
    const fields = { ...params, by: person.id, ...idsOf(body.to), on: 'LAKE' }
    return logged(log, fields, () => grants.setLake(who, body))
  })
  serveMember(app, deps.identity, getTableMoveReach, async ({ door, params, query }) =>
    answer(
      await door.read((tx) => moveReachOf(tx, deps, { ...params, folder: query.folder ?? null })),
    ),
  )
  serve(app, listDataGrants, async ({ person, params }) =>
    answer(await grants.list({ personId: person.id, companyId: params.companyId })),
  )
}

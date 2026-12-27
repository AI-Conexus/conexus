import type { GrantTo } from '@conexus/contracts'
import { listDataGrants, setConnectionAccess, setLakeAccess } from '@conexus/contracts'
import type { FastifyInstance } from 'fastify'
import { answering } from '../../platform/edit.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import { answer, serve } from '../../platform/http.ts'
import type { DataGrantDeps } from './data-grants.ts'
import { dataGrantsOf } from './data-grants.ts'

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
async function logged<T>(
  log: FailureLog,
  fields: Record<string, string>,
  work: () => Promise<T>,
): Promise<T> {
  try {
    const done = await work()
    log.info(fields, 'DATA_GRANT_SET')
    return done
  } catch (error) {
    if (
      error instanceof Failure &&
      (error.code.startsWith('DATA_GRANT_') || error.code === 'WRITE_STALE')
    )
      log.info({ ...fields, code: error.code }, 'DATA_GRANT_REFUSED')
    throw error
  }
}

/** Settings > Acessos: who uses which connection, tool and table (card of step C, U3). */
export function registerDataGrantRoutes(app: FastifyInstance, deps: DataGrantDeps) {
  const grants = dataGrantsOf(deps)
  serve(app, setConnectionAccess, async ({ person, params, body, edit, log }) => {
    const who = { personId: person.id, companyId: params.companyId }
    const fields = { ...params, by: person.id, ...idsOf(body.to), connectionId: body.connectionId }
    const done = await logged(log, fields, () => grants.setConnection(who, body, edit))
    return answering(done, () => answer(undefined))
  })
  serve(app, setLakeAccess, async ({ person, params, body, edit, log }) => {
    const who = { personId: person.id, companyId: params.companyId }
    const fields = { ...params, by: person.id, ...idsOf(body.to), on: 'LAKE' }
    const done = await logged(log, fields, () => grants.setLake(who, body, edit))
    return answering(done, () => answer(undefined))
  })
  serve(app, listDataGrants, async ({ person, params }) =>
    answer(await grants.list({ personId: person.id, companyId: params.companyId })),
  )
}

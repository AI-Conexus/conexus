import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { APP_SESSION_HEADER } from '@conexus/contracts'
import { grantsOf } from '../../modules/access/test-grants.ts'
import { appCalls } from '../../modules/connectors/test-app-calls.ts'
import { changeRoleOf, memberOn } from '../../platform/identity/test-library.ts'
import { call } from '../../testing/test-hub.ts'

/**
 * Ana's published Pedidos, which reads the Sankhya Matriz, with Dora a developer who may be given
 * it, and Carla opening the app: a developer given Pedidos, who reaches nothing herself.
 */
export async function answering(t: TestContext) {
  const on = await appCalls(t, { declared: [{ connector: 'sankhya', operations: ['empresas'] }] })
  const connectionId = await on.connect('Matriz')
  const dora = await memberOn(
    on.hub,
    on.companyId,
    { name: 'Dora Reis', email: 'dora@example.test' },
    'developer',
  )
  const grants = grantsOf(on.hub, on.companyId)
  const builds = await changeRoleOf(on.hub, on.ana, on.companyId, on.carla.id, 'developer')
  assert.equal(builds.statusCode, 200, builds.body)
  const given = await call(
    on.hub,
    on.ana,
    'PUT',
    `/api/companies/${on.companyId}/projects/${on.projectId}/people/${on.carla.id}`,
  )
  assert.equal(given.statusCode, 204, given.body)
  const carlaSession = { [APP_SESSION_HEADER]: await on.sessionOf(on.carla) }
  /** What the app gets when Carla, who reaches nothing herself, opens it. */
  async function carlaReads(): Promise<unknown> {
    return Object((await on.read({}, carlaSession)).json()).kind
  }
  async function lines(kind: string) {
    const rows = await on.hub.test.asOwner(
      'select actor_id, subject_person_id, detail from audit.admin_entry where kind = $1',
      [kind],
    )
    return rows.map((row) => ({ ...row }))
  }
  return { ...on, connectionId, dora, grants, carlaReads, lines }
}

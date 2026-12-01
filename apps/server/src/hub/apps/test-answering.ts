import type { TestContext } from 'node:test'
import { APP_SESSION_HEADER } from '@conexus/hub-api'
import { grantsOf } from '../access/test-grants.ts'
import { appCalls } from '../connectors/test-app-calls.ts'
import { memberOn } from '../identity/test-library.ts'

/**
 * Ana's published Pedidos, which reads the Sankhya Matriz, with Dora a developer who may be given
 * it, and Carla opening the app.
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

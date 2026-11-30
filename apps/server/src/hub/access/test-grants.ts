import assert from 'node:assert/strict'
import type { Role } from '@conexus/hub-api'
import { CompanyId, ConnectionId, ConnectorId, OperationId, PersonId } from '@conexus/hub-api'
import { personOf, withinVersion } from '../identity/public.ts'
import type { Hub, Person } from '../identity/test-hub.ts'
import { call } from '../identity/test-hub.ts'

export const READ = 'empresas'
export const OTHER_READ = 'buscarParceiros'
export const WRITE = 'lancarPedido'

/** Settings > Acessos as its screen sends it, by one person. */
export function grantsOf(hub: Hub, companyId: string) {
  const base = `/api/companies/${companyId}/data-grants`
  return {
    connection: (person: Person, to: object, connectionId: string, access: object) =>
      call(hub, person, 'PUT', `${base}/connection`, { to, connectionId, access }),
    lake: (person: Person, to: object, lake: object) =>
      call(hub, person, 'PUT', `${base}/lake`, { to, lake }),
    list: (person: Person) => call(hub, person, 'GET', base),
    /** The same, answered 204. */
    async set(person: Person, to: object, connectionId: string, access: object) {
      const answered = await call(hub, person, 'PUT', `${base}/connection`, {
        to,
        connectionId,
        access,
      })
      assert.equal(answered.statusCode, 204, answered.body)
    },
  }
}

export const NO_LAKE = {
  current: { kind: 'NONE' },
  tratado: { kind: 'NONE' },
  negocio: { kind: 'NONE' },
}

/** Which of the Sankhya connection's operations the person uses, through identity's one door. */
export async function usesOn(
  hub: Hub,
  input: Readonly<{ companyId: string; connectionId: string; person: Person; role: Role }>,
  operations: readonly string[] = [READ, OTHER_READ, WRITE],
  declared?: readonly string[],
) {
  const connectionId = ConnectionId.parse(input.connectionId)
  const person = personOf(PersonId.parse(input.person.id), input.role)
  const speaker =
    declared === undefined
      ? person
      : withinVersion(
          person,
          declared.map((operation) => ({ connectionId, operation: OperationId.parse(operation) })),
        )
  const answers = await hub.identity.mayUseEach(
    CompanyId.parse(input.companyId),
    speaker,
    operations.map((operation) => ({
      connectionId,
      connectorId: ConnectorId.parse('sankhya'),
      operationId: OperationId.parse(operation),
    })),
  )
  return Object.fromEntries(operations.map((operation, at) => [operation, answers[at]]))
}

import assert from 'node:assert/strict'
import type { DataGrantTarget, Role } from '@conexus/contracts'
import { CompanyId, ConnectionId, ConnectorId, OperationId, PersonId } from '@conexus/contracts'
import { personOf, withinVersion } from '../../platform/identity/index.ts'
import type { Hub, Person } from '../../testing/test-hub.ts'
import { call } from '../../testing/test-hub.ts'

export const READ = 'empresas'
export const OTHER_READ = 'buscarParceiros'
export const WRITE = 'lancarPedido'

export const NO_LAKE = {
  bronze: { kind: 'NONE' },
  silver: { kind: 'NONE' },
  gold: { kind: 'NONE' },
} as const

/** Settings > Acessos as its screen sends it, by one person. */
export function grantsOf(hub: Hub, companyId: string) {
  const base = `/api/companies/${companyId}/data-grants`
  function list(person: Person) {
    return call(hub, person, 'GET', base)
  }
  /** What the person's screen shows for one target: nothing for one who may not open it. */
  async function shown(person: Person, to: object) {
    const answered = await list(person)
    const targets: DataGrantTarget[] = Object(answered.json()).targets ?? []
    const found = targets.find((each) => JSON.stringify(each.to) === JSON.stringify(to))
    return { connections: found?.connections ?? [], lake: found?.lake ?? NO_LAKE }
  }
  /** A save from the screen as it stands now. */
  async function connection(person: Person, to: object, connectionId: string, access: object) {
    const seen = await shown(person, to)
    const from = seen.connections.find((each) => each.connectionId === connectionId)?.access
    const body = {
      to,
      connectionId,
      from: { access: from ?? { kind: 'NONE' } },
      set: { access },
    }
    return call(hub, person, 'PUT', `${base}/connection`, body)
  }
  async function lake(person: Person, to: object, access: typeof NO_LAKE | object) {
    const seen = await shown(person, to)
    const from = Object.keys(access).map((layer) => [layer, Object(seen.lake)[layer]])
    return call(hub, person, 'PATCH', `${base}/lake`, {
      to,
      place: { kind: 'LAKE' },
      from: Object.fromEntries(from),
      set: access,
    })
  }
  return {
    list,
    connection,
    lake,
    /** The same as `connection`, answered 204. */
    async set(person: Person, to: object, connectionId: string, access: object) {
      const answered = await connection(person, to, connectionId, access)
      assert.equal(answered.statusCode, 204, answered.body)
    },
  }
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

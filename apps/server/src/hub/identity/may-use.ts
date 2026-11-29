import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  OperationId,
  PersonId,
  Role,
} from '@conexus/hub-api'
import type { Database, ReadTx } from '../../platform/database.ts'
import { roleOf } from './admission.ts'
import type { Asked, Permits } from './permits.ts'

/** What a published version declares it reads and writes, each on one connection. */
export type Declared = readonly Readonly<{ connectionId: ConnectionId; operation: OperationId }>[]

/**
 * Who asks for a read. A person is held to their role in the company; a saved agent, draft or
 * published, to the role of the person who runs it now within what its version declares; a
 * published app and a copy's run to what the version declares, which publishing checked against
 * the publisher's role (decision C1): each entry is a connection of the Projeto and one of its
 * operations.
 */
export type Speaker =
  | Readonly<{ kind: 'PERSON'; personId: PersonId; role: Role }>
  | Readonly<{ kind: 'AGENT'; personId: PersonId; role: Role; declared: Declared }>
  | Readonly<{ kind: 'VERSION'; declared: Declared }>

export type PersonSpeaker = Extract<Speaker, { kind: 'PERSON' }>

export type AgentSpeaker = Extract<Speaker, { kind: 'AGENT' }>

/** The person who runs a saved agent, held within what its version declares. */
export function withinVersion(person: PersonSpeaker, declared: Declared): AgentSpeaker {
  return { kind: 'AGENT', personId: person.personId, role: person.role, declared }
}

/** The person as the role they hold now, read in the caller's transaction; none for someone who is no member. */
export async function speakerOf(
  tx: ReadTx,
  companyId: CompanyId,
  personId: PersonId,
): Promise<PersonSpeaker | undefined> {
  const role = await roleOf(tx, companyId, personId)
  return role === undefined ? undefined : personOf(personId, role)
}

/** The person with a role the caller already read (the Assistant's admission). */
export function personOf(personId: PersonId, role: Role): PersonSpeaker {
  return { kind: 'PERSON', personId, role }
}

/** The operation a speaker asks to use: the connection it runs on, the kit's connector and operation. */
export type Target = Readonly<{
  connectionId: ConnectionId
  connectorId: ConnectorId
  operationId: OperationId
}>

/** The name the model and the logs read for the speaker's role; a version has none. */
export function roleOfSpeaker(speaker: Speaker): string | null {
  return speaker.kind === 'VERSION' ? null : speaker.role
}

function declares(declared: Declared, target: Target): boolean {
  return declared.some(
    (each) => each.connectionId === target.connectionId && each.operation === target.operationId,
  )
}

/**
 * Whether the speaker may use the operation, read now: the library's own `hasPermission` (not its
 * route, which needs a session) over the company's stored roles, with no cache of ours, so a role
 * changed answers differently on the next call. The roles are read in a short transaction of their
 * own, never the caller's.
 */
export function createMayUse(database: Database, permits: Permits) {
  function asked(companyId: CompanyId, role: Role, statements: readonly Asked[]) {
    return database.read({ kind: 'COMPANY', companyId, personId: null }, (tx) =>
      permits(tx, { companyId, role, statements }),
    )
  }

  function permittedEach(companyId: CompanyId, role: Role, targets: readonly Target[]) {
    if (targets.length === 0) return Promise.resolve([])
    return asked(
      companyId,
      role,
      targets.map((target) => ({ [`connector_${target.connectorId}`]: [target.operationId] })),
    )
  }

  async function mayUseEach(
    companyId: CompanyId,
    speaker: Speaker,
    targets: readonly Target[],
  ): Promise<boolean[]> {
    switch (speaker.kind) {
      case 'PERSON':
        return permittedEach(companyId, speaker.role, targets)
      case 'VERSION':
        return targets.map((target) => declares(speaker.declared, target))
      case 'AGENT': {
        const declared = targets.filter((target) => declares(speaker.declared, target))
        const answers = await permittedEach(companyId, speaker.role, declared)
        return targets.map((target) => {
          const at = declared.indexOf(target)
          return at >= 0 && answers[at] === true
        })
      }
      default:
        return speaker satisfies never
    }
  }

  async function mayUse(companyId: CompanyId, speaker: Speaker, target: Target): Promise<boolean> {
    const [answer] = await mayUseEach(companyId, speaker, [target])
    return answer === true
  }

  /** Whether the role publishes a write that runs without asking (step 24.5), read now as `mayUse` reads. */
  async function mayPublishUnattended(companyId: CompanyId, role: Role): Promise<boolean> {
    const [answer] = await asked(companyId, role, [{ agent: ['publishUnattendedWrite'] }])
    return answer === true
  }
  return { mayUse, mayUseEach, mayPublishUnattended }
}

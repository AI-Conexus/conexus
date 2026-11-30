import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  OperationId,
  PersonId,
  Role,
} from '@conexus/hub-api'
import type { ReadTx } from '../../platform/database.ts'
import { roleOf } from './admission.ts'
import { roleAllows } from './roles.ts'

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

function holdsConnectors(role: Role): boolean {
  return roleAllows(role, { connector: ['use'] })
}

/**
 * Whether the speaker may use each operation. A person, and an agent within what its version
 * declares, use a connector only with a role that does (`connector: use`, the owner and the
 * administrator): the company's grants of data, which will open one connection to someone, do not
 * exist yet, so everyone else is refused. A published version and a copy's run use what the version
 * declares.
 */
export async function mayUseEach(
  _companyId: CompanyId,
  speaker: Speaker,
  targets: readonly Target[],
): Promise<boolean[]> {
  switch (speaker.kind) {
    case 'PERSON':
      return targets.map(() => holdsConnectors(speaker.role))
    case 'VERSION':
      return targets.map((target) => declares(speaker.declared, target))
    case 'AGENT':
      return targets.map(
        (target) => declares(speaker.declared, target) && holdsConnectors(speaker.role),
      )
    default:
      return speaker satisfies never
  }
}

export async function mayUse(
  companyId: CompanyId,
  speaker: Speaker,
  target: Target,
): Promise<boolean> {
  const [answer] = await mayUseEach(companyId, speaker, [target])
  return answer === true
}

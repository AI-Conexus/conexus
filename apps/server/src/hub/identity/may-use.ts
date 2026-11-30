import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeTableId,
  OperationId,
  PersonId,
  Role,
} from '@conexus/hub-api'
import type { Database, ReadTx } from '../../platform/database.ts'
import { roleOf } from './admission.ts'
import { roleAllows } from './roles.ts'

/** What a published version declares it reads and writes, each on one connection. */
export type Declared = readonly Readonly<{ connectionId: ConnectionId; operation: OperationId }>[]

/**
 * Who asks for a read. A person is held to their role and the company's grants of data; a saved
 * agent, draft or published, and an app to those of the person who runs it or answers for it now,
 * within what its version declares: each entry is a connection of the Projeto and one of its
 * operations.
 */
export type Speaker =
  | Readonly<{ kind: 'PERSON'; personId: PersonId; role: Role }>
  | Readonly<{ kind: 'AGENT'; personId: PersonId; role: Role; declared: Declared }>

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

/**
 * Who answers for a published app now: its publisher while a member whose role publishes; none
 * otherwise, and the app then reads nothing ("sem quem responda", derived, never stored).
 */
export async function answererOf(
  tx: ReadTx,
  companyId: CompanyId,
  publishedBy: PersonId | null,
): Promise<PersonSpeaker | undefined> {
  if (publishedBy === null) return undefined
  const person = await speakerOf(tx, companyId, publishedBy)
  return person !== undefined && roleAllows(person.role, { app: ['publish'] }) ? person : undefined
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
 * What the company's grants of data let one person use (card of step C, U3): access owns the grants
 * and reads them, handed to identity after both exist (code C4), each call afresh.
 */
export type GrantedReach = Readonly<{
  uses(target: Target): boolean
  /** A table of the `current` layer the person reads. */
  readsTable(tableId: LakeTableId): boolean
}>

/** The lake tables a person reads: every one, or only some. */
export type TablesRead = Readonly<
  { kind: 'ALL' } | { kind: 'SOME'; tables: ReadonlySet<LakeTableId> }
>

export function readsTable(read: TablesRead, tableId: LakeTableId): boolean {
  return read.kind === 'ALL' || read.tables.has(tableId)
}

export type ReachOf = (
  tx: ReadTx,
  companyId: CompanyId,
  personId: PersonId,
) => Promise<GrantedReach>

/**
 * Who uses what, read at each call and never kept. An owner or an administrator uses every
 * operation (`connector: use`); anyone else what the company granted them, their groups or the whole
 * company; an agent, besides, only what its version declares. A published version and a copy's run
 * use what the version declares. The grants are read in the caller's transaction when it gives one,
 * in a short read of their own otherwise.
 */
export function mayUseOn(deps: { database: Database; reachOf: () => ReachOf }) {
  function reachIn(companyId: CompanyId, personId: PersonId, tx: ReadTx | undefined) {
    if (tx !== undefined) return deps.reachOf()(tx, companyId, personId)
    const scope = { kind: 'COMPANY', companyId, personId } as const
    return deps.database.read(scope, (on) => deps.reachOf()(on, companyId, personId))
  }

  async function personUses(
    companyId: CompanyId,
    person: Readonly<{ personId: PersonId; role: Role }>,
    targets: readonly Target[],
    within: readonly boolean[],
    tx: ReadTx | undefined,
  ): Promise<boolean[]> {
    if (holdsConnectors(person.role)) return [...within]
    if (!within.includes(true)) return [...within]
    const reach = await reachIn(companyId, person.personId, tx)
    return targets.map((target, at) => within[at] === true && reach.uses(target))
  }

  async function mayUseEach(
    companyId: CompanyId,
    speaker: Speaker,
    targets: readonly Target[],
    tx?: ReadTx,
  ): Promise<boolean[]> {
    switch (speaker.kind) {
      case 'PERSON':
        return personUses(
          companyId,
          speaker,
          targets,
          targets.map(() => true),
          tx,
        )
      case 'AGENT':
        return personUses(
          companyId,
          speaker,
          targets,
          targets.map((target) => declares(speaker.declared, target)),
          tx,
        )
      default:
        return speaker satisfies never
    }
  }

  async function mayUse(
    companyId: CompanyId,
    speaker: Speaker,
    target: Target,
    tx?: ReadTx,
  ): Promise<boolean> {
    const [answer] = await mayUseEach(companyId, speaker, [target], tx)
    return answer === true
  }

  /**
   * Which of the company's `current` tables the person reads: all of them, and what is not copied
   * yet, for an owner or an administrator; for anyone else, of `tableIds`, those granted to them.
   */
  async function mayReadTables(
    tx: ReadTx,
    reader: Readonly<{ companyId: CompanyId; personId: PersonId; role: Role }>,
    tableIds: readonly LakeTableId[],
  ): Promise<TablesRead> {
    if (holdsConnectors(reader.role)) return { kind: 'ALL' }
    if (tableIds.length === 0) return { kind: 'SOME', tables: new Set() }
    const reach = await reachIn(reader.companyId, reader.personId, tx)
    return { kind: 'SOME', tables: new Set(tableIds.filter((id) => reach.readsTable(id))) }
  }

  return Object.freeze({ mayUseEach, mayUse, mayReadTables })
}

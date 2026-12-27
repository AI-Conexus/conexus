import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeTableId,
  OperationId,
  PersonId,
  Role,
} from '@conexus/contracts'
import type { Database, ReadTx } from '../../infra/database/database.ts'
import { roleOf } from './admission.ts'
import type { LakeReach } from './lake-reach.ts'
import { roleAllows } from './roles.ts'

/** What a published version declares it reads and writes, each on one connection. */
export type Declared = readonly Readonly<{ connectionId: ConnectionId; operation: OperationId }>[]

/**
 * Who asks for a read. A person is held to their role and the company's grants of data; a saved
 * agent, draft or published, and the Prévia to those of the person who runs or opens it now, within
 * what the version declares; a published app and a copy's run to what the version declares, which
 * publishing checked against who published (decision C1): each entry is a connection of the Projeto
 * and one of its operations.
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
 * What the company's grants of data let one person use (card of step C, U3): access owns the grants
 * and reads them, handed to identity after both exist (code C4), each call afresh.
 */
export type GrantedReach = Readonly<{
  uses(target: Target): boolean
  /** The containers of the three layers the grants cover. */
  lake: LakeReach
  /** A table of the `bronze` layer the person reads, by the name the reach covers. */
  readsTable(tableId: LakeTableId): boolean
}>

/** The lake tables a person reads: every one, or only some. */
export type TablesRead = Readonly<
  { kind: 'ALL' } | { kind: 'SOME'; tables: ReadonlySet<LakeTableId> }
>

export function readsTable(read: TablesRead, tableId: LakeTableId): boolean {
  return read.kind === 'ALL' || read.tables.has(tableId)
}

type Reader = Readonly<{ companyId: CompanyId; personId: PersonId; role: Role }>

export type ReachOf = (
  tx: ReadTx,
  companyId: CompanyId,
  personId: PersonId,
) => Promise<GrantedReach>

type MayUseDeps = Readonly<{ database: Database; reachOf: () => ReachOf }>

/** The grants are read in the caller's transaction when it gives one, in a short read of their own otherwise. */
function reachIn(deps: MayUseDeps, companyId: CompanyId, personId: PersonId, tx?: ReadTx) {
  if (tx !== undefined) return deps.reachOf()(tx, companyId, personId)
  const scope = { kind: 'COMPANY', companyId, personId } as const
  return deps.database.read(scope, (on) => deps.reachOf()(on, companyId, personId))
}

/**
 * Who uses what, read at each call and never kept. An owner or an administrator uses every
 * operation (`connector: use`); anyone else what the company granted them, their groups or the whole
 * company; an agent, besides, only what its version declares. A published version uses what it
 * declares.
 */
export function mayUseOn(deps: MayUseDeps) {
  async function personUses(
    companyId: CompanyId,
    person: Readonly<{ personId: PersonId; role: Role }>,
    targets: readonly Target[],
    within: readonly boolean[],
    tx: ReadTx | undefined,
  ): Promise<boolean[]> {
    if (holdsConnectors(person.role)) return [...within]
    if (!within.includes(true)) return [...within]
    const reach = await reachIn(deps, companyId, person.personId, tx)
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
      case 'VERSION':
        return targets.map((target) => declares(speaker.declared, target))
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

  /** Of `tableIds`, the `bronze` tables the person reads; all, and what is not copied yet, for `ALL`. */
  async function mayReadTables(
    tx: ReadTx,
    reader: Reader,
    tableIds: readonly LakeTableId[],
  ): Promise<TablesRead> {
    if (holdsConnectors(reader.role)) return { kind: 'ALL' }
    if (tableIds.length === 0) return { kind: 'SOME', tables: new Set() }
    const reach = await reachIn(deps, reader.companyId, reader.personId, tx)
    return { kind: 'SOME', tables: new Set(tableIds.filter((id) => reach.readsTable(id))) }
  }

  /** What of the lake the person reads, `ALL` as `mayReadTables`; the catalog and the read take it here (C26). */
  async function mayReadLake(tx: ReadTx, reader: Reader): Promise<LakeReach> {
    if (holdsConnectors(reader.role)) return { kind: 'ALL' }
    return (await reachIn(deps, reader.companyId, reader.personId, tx)).lake
  }

  return Object.freeze({ mayUseEach, mayUse, mayReadTables, mayReadLake })
}

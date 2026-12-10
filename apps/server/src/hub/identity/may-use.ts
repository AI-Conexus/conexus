import type {
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeTableId,
  OperationId,
  PersonId,
  Role,
  TreatmentModelId,
} from '@conexus/hub-api'
import type { Database, ReadTx } from '../../platform/database.ts'
import { roleOf } from './admission.ts'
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
  /** A table of the `current` layer the person reads. */
  readsTable(tableId: LakeTableId): boolean
  /** The treated table of that copied table, in `tratado`. */
  readsTreated(tableId: LakeTableId): boolean
  /** A business model's table, in `negocio`. */
  readsModel(modelId: TreatmentModelId): boolean
}>

/** The lake tables a person reads: every one, or only some. */
export type TablesRead = Readonly<
  { kind: 'ALL' } | { kind: 'SOME'; tables: ReadonlySet<LakeTableId> }
>

export function readsTable(read: TablesRead, tableId: LakeTableId): boolean {
  return read.kind === 'ALL' || read.tables.has(tableId)
}

/** The tables of the three areas a person reads, which an owner or an administrator reads whole. */
export type LakeReach = Readonly<{
  copied(tableId: LakeTableId): boolean
  treated(tableId: LakeTableId): boolean
  model(modelId: TreatmentModelId): boolean
}>

export type ReachOf = (
  tx: ReadTx,
  companyId: CompanyId,
  personId: PersonId,
) => Promise<GrantedReach>

type Reader = Readonly<{ companyId: CompanyId; personId: PersonId; role: Role }>

const ALL_TABLES: TablesRead = { kind: 'ALL' }
const NO_TABLES: TablesRead = { kind: 'SOME', tables: new Set() }
const EVERYTHING: LakeReach = { copied: () => true, treated: () => true, model: () => true }

function someOf(reach: GrantedReach, tableIds: readonly LakeTableId[]): TablesRead {
  return { kind: 'SOME', tables: new Set(tableIds.filter((id) => reach.readsTable(id))) }
}

function lakeReachOf(reach: GrantedReach): LakeReach {
  return { copied: reach.readsTable, treated: reach.readsTreated, model: reach.readsModel }
}

/**
 * Who uses what, read at each call and never kept. An owner or an administrator uses every
 * operation (`connector: use`); anyone else what the company granted them, their groups or the whole
 * company; an agent, besides, only what its version declares. A published version uses what it
 * declares. The grants are read in the caller's transaction when it gives one, in a short read of
 * their own otherwise.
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

  /**
   * Which of the company's `current` tables the person reads: all of them, and what is not copied
   * yet, for an owner or an administrator; for anyone else, of `tableIds`, those granted to them.
   */
  async function mayReadTables(tx: ReadTx, reader: Reader, tableIds: readonly LakeTableId[]) {
    if (holdsConnectors(reader.role)) return ALL_TABLES
    if (tableIds.length === 0) return NO_TABLES
    return someOf(await reachIn(reader.companyId, reader.personId, tx), tableIds)
  }

  /** What of `current`, `tratado` and `negocio` the person reads; `raw` is no mark's (F13). */
  async function mayReadLake(tx: ReadTx, reader: Reader): Promise<LakeReach> {
    if (holdsConnectors(reader.role)) return EVERYTHING
    return lakeReachOf(await reachIn(reader.companyId, reader.personId, tx))
  }

  return Object.freeze({ mayUseEach, mayUse, mayReadTables, mayReadLake })
}

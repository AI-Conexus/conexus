import type {
  AppReading,
  CatalogSystem,
  CompanyId,
  ConnectionId,
  ConnectorId,
  LakeFolder,
  LakeLayer,
  LakeTableId,
  LakeTableName,
  OperationEffect,
  OperationId,
  PersonId,
  ProjectId,
  TreatmentModelId,
} from '@conexus/contracts'
import { z } from 'zod'
import type { ReadTx } from '../../infra/database/database.ts'
import type { Declared } from '../../platform/identity/index.ts'

export type Place = Readonly<{ kind: 'COMPANY' } | { kind: 'PROJECT'; projectId: ProjectId }>

/** Which connections a conversation reads: every one its place offers, or the ones it chose. */
export type Choice = Readonly<
  { kind: 'ANY' } | { kind: 'CHOSEN'; connections: readonly ConnectionId[] }
>

export function chosenIn(choice: Choice, connection: ConnectionId): boolean {
  return choice.kind === 'ANY' || choice.connections.includes(connection)
}

/** Who asks, where, through which consumer: what the door is told before it reads anything. */
export type ConsumerContext = Readonly<
  | {
      consumer: 'assistant'
      companyId: CompanyId
      personId: PersonId
      place: Place
      choice: Choice
    }
  | { consumer: 'builder'; companyId: CompanyId; personId: PersonId; projectId: ProjectId }
  | { consumer: 'construtor'; companyId: CompanyId; personId: PersonId; projectId: ProjectId }
  | {
      consumer: 'agent'
      companyId: CompanyId
      personId: PersonId
      place: Place
      declared: Declared
      choice: Choice
    }
>

export type Consumer = ConsumerContext['consumer']

/** One thing the door answers for: one operation of one connection. */
export const LeafKey = z.string().brand<'LeafKey'>()
export type LeafKey = z.infer<typeof LeafKey>

export type Verdict = Readonly<
  | { kind: 'ALLOWED'; ceiling: OperationEffect }
  | { kind: 'REFUSED'; reason: 'OUT_OF_REACH' | 'ABOVE_CEILING' }
>

/** What today's owners say a place offers, read in the door's one transaction; they admit nobody. */
export type AccessSources = Readonly<{
  systems(
    tx: ReadTx,
    at: Readonly<{ companyId: CompanyId; place: Place }>,
  ): Promise<readonly CatalogSystem[]>
  /** What the kit's operation does, or `undefined` for one the kit does not declare. */
  effectOf(connectorId: ConnectorId, operationId: OperationId): 'READ' | 'WRITE' | undefined
  /** Every read and write the kit declares for one of the company's connections; none for another's. */
  operationsOf(
    tx: ReadTx,
    at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>,
  ): Promise<readonly OperationId[] | undefined>
  /** The company's published apps that read a connection. */
  appsReading(tx: ReadTx, companyId: CompanyId): Promise<AppReading[]>
  /** The names of the company's copied tables and models, which a mark on one names by its id. */
  lakeNames(tx: ReadTx): Promise<LakeNames>
  /** A layer's folders, the ones made and the ones its tables' names carry. */
  lakeFolders(tx: ReadTx, companyId: CompanyId, layer: LakeLayer): Promise<readonly LakeFolder[]>
}>

export type LakeNames = Readonly<{
  /** A copied table's name in each area it can be marked in: a move renames only `silver`. */
  tables: ReadonlyMap<LakeTableId, Readonly<Record<'bronze' | 'silver', LakeTableName>>>
  models: ReadonlyMap<TreatmentModelId, LakeTableName>
}>

export type Snapshot = Readonly<{
  systems: readonly CatalogSystem[]
  /** The operations `mayUseEach` allowed. */
  allowed: ReadonlySet<LeafKey>
}>

/** Every operation in reach, with the most it may do. */
export type Reach = ReadonlyMap<LeafKey, OperationEffect>

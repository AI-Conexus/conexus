import type {
  AgentId,
  CompanyId,
  ConnectionId,
  LakeColumn,
  LakeTableName,
  LocalizedText,
  TableRef,
} from '@conexus/contracts'
import type { LakeId, LakeReads, Where } from '../../infra/aws/aws.ts'
import type { Database, ReadTx } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import type { Access } from '../../modules/access/index.ts'
import type { Connectors, TurnKey } from '../../modules/connectors/index.ts'
import type { IdentityPorts, PersonSpeaker, Speaker } from '../../platform/identity/index.ts'
import type { ProjectPorts } from '../projects/public.ts'

/** A table of `bronze` the lake holds, as the copies keep it. */
type CopiedTable = Readonly<{
  name: LakeTableName
  label: string
  localizedLabel: LocalizedText | null
  columns: readonly LakeColumn[]
  copiedAt: Date | null
}>

/** A table of `silver` or `gold`, as the treatment keeps it. */
type TreatedTable = Readonly<{
  layer: 'silver' | 'gold'
  name: LakeTableName
  label: string
  localizedLabel: LocalizedText | null
  builtAt: Date | null
}>

/**
 * What the lake's reads need of the copies, the treatment and AWS, given by the Hub's start: data
 * imports neither subject (C4, C6).
 */
type LakeDeps = Readonly<{
  lakeOf(
    tx: ReadTx,
    companyId: CompanyId,
  ): Promise<Readonly<{ where: Where; lakeId: LakeId; template: string; ready: boolean }> | null>
  /** The recipes whose lakes the Hub reads. */
  readable: ReadonlySet<string>
  copied(tx: ReadTx, companyId: CompanyId): Promise<readonly CopiedTable[]>
  treated(tx: ReadTx, companyId: CompanyId): Promise<readonly TreatedTable[]>
  /** The lake tables, as `layer.name`, that hold what came from a connection: its copies and what the treatment made of them. */
  derivedFrom(
    tx: ReadTx,
    companyId: CompanyId,
    connectionId: ConnectionId,
  ): Promise<readonly string[]>
  reads: LakeReads
  /** The tables a SQL names: the treatment's reading of SQL. */
  named(sql: string): readonly TableRef[]
}>

export type DataDeps = {
  database: Database
  identity: IdentityPorts
  log: FailureLog
  access: Access
  /** The Assistant's door, made after the data: a live read and an act go through it. */
  connectors: () => Pick<Connectors, 'assistant'>
  projects: ProjectPorts
  lake: LakeDeps
}

/** The turn a live read or an act spends, as the write funnel names who speaks (write.ts WriteRequest): a person, or a saved agent's version. */
export type TurnBinding = Readonly<{ turn: TurnKey }> &
  (
    | Readonly<{ speaker: PersonSpeaker }>
    | Readonly<{ speaker: Extract<Speaker, { kind: 'AGENT' }>; agentId: AgentId; number: number }>
  )

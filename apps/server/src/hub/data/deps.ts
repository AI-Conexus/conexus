import type {
  AgentId,
  CompanyId,
  LakeTableId,
  LakeTableName,
  TreatmentModelId,
} from '@conexus/hub-api'
import type { LakeId, LakeReads, Where } from '../../platform/aws.ts'
import type { Database, ReadTx } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { Access } from '../access/public.ts'
import type { Connectors, TurnKey } from '../connectors/public.ts'
import type { IdentityPorts, PersonSpeaker, Speaker } from '../identity/public.ts'
import type { ProjectPorts } from '../projects/public.ts'

/** A table of `current` the lake holds, as the copies keep it. */
type CopiedTable = Readonly<{
  id: LakeTableId
  name: LakeTableName
  label: string
  columns: readonly Readonly<{ name: string; type: string }>[]
  copiedAt: Date | null
}>

/** A table of `tratado` or `negocio` a round has built, as the treatment keeps it. */
type BuiltTable = Readonly<{ builtAt: Date; label: string; name: LakeTableName }> &
  Readonly<
    { layer: 'tratado'; copied: LakeTableId } | { layer: 'negocio'; model: TreatmentModelId }
  >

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
  copied(tx: ReadTx): Promise<readonly CopiedTable[]>
  built(tx: ReadTx, companyId: CompanyId): Promise<readonly BuiltTable[]>
  reads: LakeReads
  /** The tables of the lake a SQL names, as `area.table`: the treatment's reading of SQL, which data does not import (C4, C6). */
  named(sql: string): readonly string[]
  /** Asks for the company's marks to be made the lake's again; never awaited. */
  reconcile(companyId: CompanyId): void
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

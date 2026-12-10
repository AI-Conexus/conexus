import type { CompanyId, LakeTableId, PersonId, TreatmentModelId } from '@conexus/hub-api'
import { and, eq, inArray, or } from 'drizzle-orm'
import type { ReadTx } from '../../platform/database.ts'
import type { GrantedReach, Target } from '../identity/public.ts'
import type { DataGrantDeps } from './data-grants.ts'
import { dataGrant } from './tables.ts'

type Row = typeof dataGrant.$inferSelect
type Who = Readonly<{ personId: PersonId; companyId: CompanyId }>

/**
 * Who reaches a person's grants: the whole company, their groups and themself. A grant only adds,
 * so the sum is every row that names one of them.
 */
async function rowsReaching(tx: ReadTx, deps: DataGrantDeps, who: Who): Promise<Row[]> {
  const teams = await deps.identity.teamIdsOf(tx, who.companyId, who.personId)
  return tx
    .select()
    .from(dataGrant)
    .where(
      and(
        eq(dataGrant.companyId, who.companyId),
        or(
          eq(dataGrant.toKind, 'COMPANY'),
          eq(dataGrant.personId, who.personId),
          teams.length === 0 ? undefined : inArray(dataGrant.teamId, [...teams]),
        ),
      ),
    )
}

type Folded = {
  reads: Set<string>
  writes: Set<string>
  tools: Set<string>
  tables: Set<string>
  /** The treated table of each copied table the person reads, by the copied table's id. */
  treated: Set<string>
  models: Set<string>
  /** The areas the person reads whole: a mark on a layer reaches every table the area holds. */
  layers: Set<string>
}

/** What each kind of row adds to a person's reach; a model of `negocio` reaches no connector. */
const FOLD: Record<Row['onKind'], (folded: Folded, row: Row) => void> = {
  CONNECTION: (folded, { connectionId, level }) => {
    if (connectionId === null || level === null) return
    folded.reads.add(connectionId)
    if (level === 'WRITE') folded.writes.add(connectionId)
  },
  TOOL: (folded, { connectionId, operationId }) => {
    if (connectionId !== null && operationId !== null)
      folded.tools.add(`${connectionId}:${operationId}`)
  },
  LAYER: (folded, { layer }) => {
    if (layer !== null) folded.layers.add(layer)
  },
  LAKE_TABLE: (folded, { layer, lakeTableId }) => {
    if (lakeTableId === null) return
    if (layer === 'current') folded.tables.add(lakeTableId)
    if (layer === 'tratado') folded.treated.add(lakeTableId)
  },
  TREATMENT_MODEL: (folded, { treatmentModelId }) => {
    if (treatmentModelId !== null) folded.models.add(treatmentModelId)
  },
}

/** What one person's grants reach, read afresh in the caller's transaction (handed to identity). */
export function reachOfOn(deps: DataGrantDeps) {
  return async (tx: ReadTx, companyId: CompanyId, personId: PersonId): Promise<GrantedReach> => {
    const rows = await rowsReaching(tx, deps, { companyId, personId })
    const folded: Folded = {
      reads: new Set(),
      writes: new Set(),
      tools: new Set(),
      tables: new Set(),
      ...{ treated: new Set(), models: new Set(), layers: new Set() },
    }
    for (const row of rows) FOLD[row.onKind](folded, row)
    const { reads, writes, tools, tables } = folded
    return {
      uses(target: Target) {
        const effect = deps.sources.effectOf(target.connectorId, target.operationId)
        if (effect === undefined) return false
        if (tools.has(`${target.connectionId}:${target.operationId}`)) return true
        return (effect === 'READ' ? reads : writes).has(target.connectionId)
      },
      readsTable: (tableId: LakeTableId) => folded.layers.has('current') || tables.has(tableId),
      readsTreated: (tableId: LakeTableId) =>
        folded.layers.has('tratado') || folded.treated.has(tableId),
      readsModel: (modelId: TreatmentModelId) =>
        folded.layers.has('negocio') || folded.models.has(modelId),
    }
  }
}

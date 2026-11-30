import type { CompanyId, LakeTableId, PersonId } from '@conexus/hub-api'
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
  levels: Map<string, 'READ' | 'WRITE'>
  tools: Set<string>
  tables: Set<string>
  currentLayer: boolean
}

/** What each kind of row adds to a person's reach; a model of `negocio` reaches no connector. */
const FOLD: Record<Row['onKind'], (folded: Folded, row: Row) => void> = {
  CONNECTION: (folded, { connectionId, level }) => {
    if (connectionId === null || level === null || folded.levels.get(connectionId) === 'WRITE')
      return
    folded.levels.set(connectionId, level)
  },
  TOOL: (folded, { connectionId, operationId }) => {
    if (connectionId !== null && operationId !== null)
      folded.tools.add(`${connectionId}:${operationId}`)
  },
  LAYER: (folded, { layer }) => {
    if (layer === 'current') folded.currentLayer = true
  },
  LAKE_TABLE: (folded, { layer, lakeTableId }) => {
    if (layer === 'current' && lakeTableId !== null) folded.tables.add(lakeTableId)
  },
  TREATMENT_MODEL: () => undefined,
}

/** What one person's grants reach, read afresh in the caller's transaction (handed to identity). */
export function reachOfOn(deps: DataGrantDeps) {
  return async (tx: ReadTx, companyId: CompanyId, personId: PersonId): Promise<GrantedReach> => {
    const rows = await rowsReaching(tx, deps, { companyId, personId })
    const folded: Folded = {
      levels: new Map(),
      tools: new Set(),
      tables: new Set(),
      currentLayer: false,
    }
    for (const row of rows) FOLD[row.onKind](folded, row)
    const { levels, tools, tables } = folded
    return {
      uses(target: Target) {
        const effect = deps.sources.effectOf(target.connectorId, target.operationId)
        if (effect === undefined) return false
        if (tools.has(`${target.connectionId}:${target.operationId}`)) return true
        const level = levels.get(target.connectionId)
        return effect === 'READ' ? level !== undefined : level === 'WRITE'
      },
      readsTable: (tableId: LakeTableId) => folded.currentLayer || tables.has(tableId),
    }
  }
}

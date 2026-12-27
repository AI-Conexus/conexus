import type { CompanyId, PersonId } from '@conexus/contracts'
import { LakeFolder, LakeTableId, TreatmentModelId } from '@conexus/contracts'
import { and, eq, inArray, or } from 'drizzle-orm'
import type { ReadTx } from '../../infra/database/database.ts'
import type { GrantedReach, LakeContainer, Target } from '../../platform/identity/index.ts'
import { lakeReachOf, reachesTable } from '../../platform/identity/index.ts'
import type { DataGrantDeps } from './data-grants.ts'
import type { LakeNames } from './model.ts'
import { dataGrant } from './schema.ts'

export type Row = typeof dataGrant.$inferSelect
type Who = Readonly<{ personId: PersonId; companyId: CompanyId }>

/**
 * Which grants reach one person: the whole company's, their own and their groups'. A grant only
 * adds, so their reach is the sum of those rows. Said here once, for the query and for rows already
 * read: `own` leaves the company's out, for who must tell the two apart (the move's warning).
 */
export function reaching(personId: PersonId, teamIds: readonly string[]) {
  return {
    rows: or(
      eq(dataGrant.toKind, 'COMPANY'),
      eq(dataGrant.personId, personId),
      teamIds.length === 0 ? undefined : inArray(dataGrant.teamId, [...teamIds]),
    ),
    own: (row: Row) =>
      row.personId === personId || (row.teamId !== null && teamIds.includes(row.teamId)),
  }
}

async function rowsReaching(tx: ReadTx, deps: DataGrantDeps, who: Who): Promise<Row[]> {
  const teams = await deps.identity.teamIdsOf(tx, who.companyId, who.personId)
  return tx
    .select()
    .from(dataGrant)
    .where(and(eq(dataGrant.companyId, who.companyId), reaching(who.personId, teams).rows))
}

type Folded = {
  reads: Set<string>
  writes: Set<string>
  tools: Set<string>
  marks: Row[]
}

function mark(folded: Folded, row: Row) {
  folded.marks.push(row)
}

/** What each kind of row adds to a person's reach; a mark on the lake reaches no connector. */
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
  LAYER: mark,
  FOLDER: mark,
  LAKE_TABLE: mark,
  TREATMENT_MODEL: mark,
}

const NO_NAMES: LakeNames = { tables: new Map(), models: new Map() }

/** A mark on a copied table covers it by the name it has in the mark's area. */
function copiedContainerOf({ layer, lakeTableId }: Row, names: LakeNames): LakeContainer[] {
  if (lakeTableId === null || (layer !== 'bronze' && layer !== 'silver')) return []
  const table = names.tables.get(LakeTableId.parse(lakeTableId))
  return table === undefined ? [] : [{ kind: 'TABLE', layer, name: table[layer] }]
}

/** The container a mark covers; a table or model gone meanwhile covers nothing. */
export function containerOf(row: Row, names: LakeNames): LakeContainer[] {
  const { layer } = row
  switch (row.onKind) {
    case 'LAYER':
      return layer === null ? [] : [{ kind: 'LAYER', layer }]
    case 'FOLDER':
      return layer === null || row.folder === null
        ? []
        : [{ kind: 'FOLDER', layer, folder: LakeFolder.parse(row.folder) }]
    case 'LAKE_TABLE':
      return copiedContainerOf(row, names)
    case 'TREATMENT_MODEL': {
      const id = row.treatmentModelId
      const name = id === null ? undefined : names.models.get(TreatmentModelId.parse(id))
      return name === undefined ? [] : [{ kind: 'TABLE', layer: 'gold', name }]
    }
    default:
      return []
  }
}

/** What one person's grants reach, read afresh in the caller's transaction (handed to identity). */
export function reachOfOn(deps: DataGrantDeps) {
  return async (tx: ReadTx, companyId: CompanyId, personId: PersonId): Promise<GrantedReach> => {
    const rows = await rowsReaching(tx, deps, { companyId, personId })
    const folded: Folded = { reads: new Set(), writes: new Set(), tools: new Set(), marks: [] }
    for (const row of rows) FOLD[row.onKind](folded, row)
    const { reads, writes, tools, marks } = folded
    const names = marks.length === 0 ? NO_NAMES : await deps.sources.lakeNames(tx)
    const lake = lakeReachOf(marks.flatMap((row) => containerOf(row, names)))
    return {
      uses(target: Target) {
        const effect = deps.sources.effectOf(target.connectorId, target.operationId)
        if (effect === undefined) return false
        if (tools.has(`${target.connectionId}:${target.operationId}`)) return true
        return (effect === 'READ' ? reads : writes).has(target.connectionId)
      },
      lake,
      readsTable(tableId: LakeTableId) {
        const name = names.tables.get(tableId)?.bronze
        return name !== undefined && reachesTable(lake, 'bronze', name)
      },
    }
  }
}

import type { LakeTableName } from '@conexus/contracts'
import { and, desc, eq } from 'drizzle-orm'
import type { ReadTx } from '../../../infra/database/database.ts'
import { Failure } from '../../../infra/failure.ts'
import { businessModelsOf } from './business-models.ts'
import { markedAndTemplatesOf } from './models.ts'
import { treatmentMovedTable } from './schema.ts'
import type { MoveDeps, OfTable } from './table-move.ts'

function notFound() {
  return new Failure('NOT_FOUND', { details: { reason: 'TABLE' } })
}

/** The tables of the area as they are named now, each with the id a move records. */
async function namedNow(deps: MoveDeps, tx: ReadTx, at: OfTable) {
  if (at.layer === 'silver') {
    const { templates } = await markedAndTemplatesOf(deps, tx, at.companyId)
    return templates.map((table) => ({ id: table.id, name: table.silverName }))
  }
  return (await businessModelsOf(tx)).map(({ id, name }) => ({ id, name }))
}

/**
 * The name the table that once had the asked name has now, so the old address opens it. The newest
 * move of the name wins, and its table is followed to its present name: a table moved twice is
 * reached from both of its old names. A name some table holds today is not a forward, and neither is
 * a name no move left, a Bronze one (it never moves) or one whose table is gone.
 */
export async function movedTableOf(
  deps: MoveDeps,
  tx: ReadTx,
  at: OfTable,
): Promise<LakeTableName> {
  const { layer } = at
  if (layer === 'bronze') throw notFound()
  const [left] = await tx
    .select({ tableId: treatmentMovedTable.tableId })
    .from(treatmentMovedTable)
    .where(
      and(
        eq(treatmentMovedTable.companyId, at.companyId),
        eq(treatmentMovedTable.layer, layer),
        eq(treatmentMovedTable.oldName, at.table),
      ),
    )
    .orderBy(desc(treatmentMovedTable.movedAt), desc(treatmentMovedTable.id))
    .limit(1)
  const tables = await namedNow(deps, tx, at)
  const now = tables.find((table) => table.id === left?.tableId)
  if (left === undefined || now === undefined || tables.some((table) => table.name === at.table))
    throw notFound()
  return now.name
}

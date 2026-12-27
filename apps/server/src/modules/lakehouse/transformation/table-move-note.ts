/**
 * The note of a move (card #2422): the lake's rename cannot share a transaction with the Hub's
 * record, so the move is committed here before the lake is touched, and the next move, treatment run,
 * drop of a table, disconnection or start of the Hub ends what it finds. A note ends one way, the first time, repeated or after a stop:
 * forward while the move still holds, back when it does not. The rename is safe to repeat under it,
 * since a table the lake lacks is not a refusal.
 */
import type { CompanyId } from '@conexus/contracts'
import { LakeFolder, LakeTableName, MovedTableId, PersonId } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { LakeTables } from '../../../infra/aws/aws.ts'
import type { CommandTx } from '../../../infra/database/database.ts'
import { allowIdle } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { Failure } from '../../../infra/failure.ts'
import { lakeOf } from '../ingestion/index.ts'
import type { TreatmentReads } from './models.ts'
import { treatmentTableMove } from './schema.ts'
import type { OfTable, Plan } from './table-move-plan.ts'
import { planOf, write } from './table-move-plan.ts'
import { lockCompanyProposals } from './versions.ts'

export type MoveEndDeps = TreatmentReads & Readonly<{ tables: LakeTables; log: FailureLog }>

// The rename and the few reads around it: AWS is given 3 s.
const RENAME_IDLE_MS = 30_000

export async function noteMove(
  tx: CommandTx,
  at: OfTable & Readonly<{ layer: 'silver' | 'gold' }>,
  move: Readonly<{ tableId: MovedTableId; folder: LakeFolder | null; to: LakeTableName }>,
) {
  await tx.insert(treatmentTableMove).values({
    companyId: at.companyId,
    layer: at.layer,
    tableId: move.tableId,
    fromName: at.table,
    folder: move.folder,
    toName: move.to,
    movedBy: at.person,
  })
}

/** The move's plan as the company stands now, or why it no longer holds. */
async function planNow(deps: MoveEndDeps, tx: CommandTx, at: OfTable, folder: LakeFolder | null) {
  try {
    return await planOf(deps, tx, at, folder)
  } catch (error) {
    if (error instanceof Failure) return error
    throw error
  }
}

async function renamed(
  deps: MoveEndDeps,
  tx: CommandTx,
  companyId: CompanyId,
  table: Readonly<{ layer: 'silver' | 'gold'; from: string; to: string }>,
) {
  const lake = await lakeOf(tx, companyId)
  // No lake: nothing holds the table's name but the Hub.
  if (lake === null) return 'MISSING'
  await allowIdle(tx, RENAME_IDLE_MS)
  const from = { namespace: table.layer, name: table.from }
  const answer = await deps.tables.rename(lake.where, lake.lakeId, from, table.to)
  // No answer says nothing of what the lake did: the note stays, and the next writer asks again.
  if (answer.kind !== 'DONE') {
    const said = { companyId, call: 'RenameTable', answer: answer.kind }
    deps.log.error(said, 'LAKE_TABLE_MOVE_AWS_UNAVAILABLE')
    throw new Failure('COPY_AWS_UNAVAILABLE')
  }
  return answer.value
}

/** How a note ended: the plan it wrote, or why the table kept its old name. */
export type MoveEnd =
  | Readonly<{ tableId: MovedTableId; plan: Plan }>
  | Readonly<{ tableId: MovedTableId; refusal: Failure }>

function undone(
  deps: MoveEndDeps,
  said: Readonly<Record<string, string>>,
  tableId: MovedTableId,
  refusal: Failure,
): MoveEnd {
  deps.log.info({ ...said, code: refusal.code }, 'LAKE_TABLE_MOVE_UNDONE')
  return { tableId, refusal }
}

/**
 * Ends the company's noted move, under the company's proposal lock, which it holds to the caller's
 * commit; null when none is noted. A treatment save takes the lock and leaves the note: the move is
 * checked again here.
 */
export async function endNotedMove(
  deps: MoveEndDeps,
  tx: CommandTx,
  companyId: CompanyId,
): Promise<MoveEnd | null> {
  await lockCompanyProposals(tx, companyId)
  const [note] = await tx
    .select()
    .from(treatmentTableMove)
    .where(eq(treatmentTableMove.companyId, companyId))
  if (note === undefined) return null
  const { layer } = note
  const tableId = MovedTableId.parse(note.tableId)
  const from = LakeTableName.parse(note.fromName)
  const to = LakeTableName.parse(note.toName)
  const person = PersonId.parse(note.movedBy)
  const folder = LakeFolder.nullable().parse(note.folder)
  const at = { person, companyId, layer, table: from }
  const plan = await planNow(deps, tx, at, folder)
  const holds = !(plan instanceof Failure) && plan.found.id === tableId
  const names = holds ? { from, to } : { from: to, to: from }
  const answer = await renamed(deps, tx, companyId, { layer, ...names })
  await tx.delete(treatmentTableMove).where(eq(treatmentTableMove.companyId, companyId))
  const said = { by: person, companyId, layer, table: from, to }
  if (plan instanceof Failure) return undone(deps, said, tableId, plan)
  if (!holds) return undone(deps, said, tableId, new Failure('WRITE_STALE'))
  if (answer === 'TAKEN') return undone(deps, said, tableId, new Failure('LAKE_TABLE_NAME_TAKEN'))
  await write(tx, at, plan)
  deps.log.info(said, 'LAKE_TABLE_MOVE_ENDED')
  return { tableId, plan }
}

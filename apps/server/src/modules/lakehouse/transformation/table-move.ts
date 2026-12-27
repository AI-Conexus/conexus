import type {
  CompanyId,
  LakeFolder,
  LakeLayer,
  LakeTableName,
  MovedTableId,
  ReachTarget,
  TableReader,
} from '@conexus/contracts'
import { TableRef } from '@conexus/contracts'
import type { CommandTx, ReadTx } from '../../../infra/database/database.ts'
import type { Compared, OnlyAt, Open } from '../../../infra/edit/edit.ts'
import { answering } from '../../../infra/edit/edit.ts'
import { Failure } from '../../../infra/failure.ts'
import { lakeOf } from '../ingestion/index.ts'
import { businessModelsOf, readersOf } from './business-models.ts'
import type { TreatmentReads } from './models.ts'
import { treatmentLakeOf } from './models.ts'
import type { MoveEndDeps } from './table-move-note.ts'
import { endNotedMove, noteMove } from './table-move-note.ts'
import type { OfTable } from './table-move-plan.ts'
import { nameOfTable, planOf, tableAt, targetOf } from './table-move-plan.ts'
import type { VersionDeps } from './versions.ts'
import { whoOf } from './versions.ts'

export type { OfTable } from './table-move-plan.ts'

type ReachChange = Readonly<{ loses: ReachTarget[]; gains: ReachTarget[] }>

export type MoveDeps = VersionDeps &
  MoveEndDeps &
  Readonly<{
    /** Whose reading changes when the table takes the name `to`; the grants are access's. */
    moveReach(
      tx: ReadTx,
      move: Readonly<{
        companyId: CompanyId
        layer: LakeLayer
        table: LakeTableName
        to: LakeTableName
      }>,
    ): Promise<ReachChange>
  }>

export function listReaders(deps: MoveDeps, at: OfTable): Promise<TableReader[]> {
  return deps.identity.commandAs(whoOf(at), 'manageDataGrants', async (tx) => {
    await tableAt(deps, tx, at)
    const readers = readersOf(await businessModelsOf(tx), TableRef.parse(at))
    return readers.map(({ id, name }) => ({ id, name }))
  })
}

/** A company whose lake cannot take a rename is refused before anything is noted. */
async function lakeToRename(deps: TreatmentReads, tx: ReadTx, companyId: CompanyId) {
  const state = await treatmentLakeOf(deps, tx, companyId)
  if (state.state !== 'CURRENT' || (await lakeOf(tx, companyId)) === null)
    throw new Failure('LAKE_NOT_READY')
}

/**
 * Who stops and who starts reading the table if it moves into `folder`, or the refusal the move
 * itself would answer: the same plan, with nothing written.
 */
export async function previewMove(
  deps: MoveDeps,
  write: <T>(work: (tx: CommandTx) => Promise<T>) => Promise<T>,
  at: OfTable,
  folder: LakeFolder | null,
): Promise<ReachChange> {
  return write(async (tx) => {
    const { name } = await planOf(deps, tx, at, folder)
    if (name === at.table) return { loses: [], gains: [] }
    const reach = await deps.moveReach(tx, { ...at, to: name })
    await lakeToRename(deps, tx, at.companyId)
    return reach
  })
}

/** What the person asked: where to, and the table they saw under the name the address carries. */
export type MoveAsk = Readonly<{ tableId: MovedTableId; folder: LakeFolder | null }>

/** The table at the address now; undefined when the name holds none. */
async function idAt(deps: MoveDeps, tx: ReadTx, at: OfTable) {
  try {
    return (await tableAt(deps, tx, at)).id
  } catch (error) {
    if (error instanceof Failure) return undefined
    throw error
  }
}

/** The answer of a move that already stands, so a repeat of it succeeds and acts on nothing. */
async function standing(deps: MoveDeps, tx: ReadTx, at: OfTable, ask: MoveAsk) {
  const name = await nameOfTable(deps, tx, at, ask.tableId)
  if (name === undefined || name === at.table) return undefined
  return name === targetOf(at.table, ask.folder) ? { name } : undefined
}

/** Plans under the lock and commits the note of the move, which `endMove` then carries out. */
async function noteUnderLock(deps: MoveDeps, tx: CommandTx, at: OfTable, ask: MoveAsk) {
  const plan = await planOf(deps, tx, at, ask.folder)
  const { layer } = plan.found
  if (plan.name !== at.table) {
    await lakeToRename(deps, tx, at.companyId)
    const move = { tableId: ask.tableId, folder: ask.folder, to: plan.name }
    await noteMove(tx, { ...at, layer }, move)
  }
  return { name: plan.name }
}

/**
 * Ends the note this move committed, unless another writer got there first, and refuses with what
 * undid it: the table stands under the new name, or the person is told why it does not.
 */
async function endMove(deps: MoveDeps, door: Open, at: OfTable, ask: MoveAsk, to: LakeTableName) {
  const { end, name } = await door(async (tx) => {
    const end = await endNotedMove(deps, tx, at.companyId)
    return { end, name: await nameOfTable(deps, tx, at, ask.tableId) }
  })
  if (end !== null && end.tableId === ask.tableId) {
    if ('refusal' in end) throw end.refusal
    // Ended and written here: an unmark saved meanwhile may have taken the table off the list.
    return
  }
  if (name === to) return
  // Another writer ended it backwards: the plan says why, or the table changed since.
  await door((tx) => planOf(deps, tx, at, ask.folder))
  throw new Failure('WRITE_STALE')
}

export async function moveTable(
  deps: MoveDeps,
  at: OfTable,
  ask: MoveAsk,
  seen: OnlyAt<unknown>,
): Promise<Compared<Readonly<{ name: LakeTableName; rewritten: TableReader[] }>>> {
  const door: Open = (work) => deps.identity.commandAs(whoOf(at), 'manageDataGrants', work)
  // In a transaction of its own: a refusal below rolls back, and the ending must not go with it.
  await door((tx) => endNotedMove(deps, tx, at.companyId))
  const noted = await seen.commit(door, {
    lock: async (tx) => {
      if (at.layer === 'bronze') throw new Failure('LAKE_TABLE_MOVE_BRONZE')
      await endNotedMove(deps, tx, at.companyId)
    },
    current: (tx) => idAt(deps, tx, at),
    already: (tx) => standing(deps, tx, at, ask),
    write: (tx) => noteUnderLock(deps, tx, at, ask),
  })
  return answering(noted, async ({ name }) => {
    if (name === at.table) return { name, rewritten: [] }
    await endMove(deps, door, at, ask, name)
    const ref = TableRef.parse({ layer: at.layer, table: name })
    const readers = await door(async (tx) => readersOf(await businessModelsOf(tx), ref))
    return { name, rewritten: readers.map(({ id, name: reader }) => ({ id, name: reader })) }
  })
}

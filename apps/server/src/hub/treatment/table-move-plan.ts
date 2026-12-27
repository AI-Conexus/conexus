import { randomUUID } from 'node:crypto'
import type {
  CompanyId,
  LakeFolder,
  LakeLayer,
  MovedTableId,
  TreatTest,
  VersionView,
} from '@conexus/contracts'
import { LakeTableName, TableRef, TREATMENT_SQL_MAX } from '@conexus/contracts'
import { and, desc, eq, isNull, notInArray, sql } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { refuseRemoving } from '../../modules/connectors/index.ts'
import { heldSilverNames, lakeFolderExists, renameSilverTable } from '../copies/public.ts'
import { businessModelsOf, readersOf, readsIt, same } from './business-models.ts'
import type { TreatmentReads } from './models.ts'
import { markedAndTemplatesOf } from './models.ts'
import { readModelSql, renamedReads } from './sql.ts'
import {
  treatmentModel,
  treatmentModelRun,
  treatmentMovedTable,
  treatmentRun,
  treatmentVersion,
} from './tables.ts'
import { modelNameOf } from './treat-task.ts'
import type { Asked } from './versions.ts'
import { hashOf } from './versions.ts'

export type OfTable = Asked & Readonly<{ layer: LakeLayer; table: LakeTableName }>

type Text = Readonly<{ sql: string; inputs: TableRef[]; tests: TreatTest[]; hash: string }>

/** The copied table or the model the name is, in its area; a name the area does not hold is not found. */
export async function tableAt(deps: TreatmentReads, tx: ReadTx, at: OfTable) {
  if (at.layer === 'silver') {
    const { templates } = await markedAndTemplatesOf(deps, tx, at.companyId)
    const copied = templates.find((table) => table.silverName === at.table)
    if (copied !== undefined)
      return {
        ...{ layer: at.layer, id: copied.id, copyName: copied.name },
        connectionId: copied.connectionId,
      }
  }
  if (at.layer === 'gold') {
    const model = (await businessModelsOf(tx)).find((each) => each.name === at.table)
    if (model !== undefined) return { layer: at.layer, id: model.id }
  }
  throw new Failure('NOT_FOUND', { details: { reason: 'TABLE' } })
}

/** The name the Hub gives now to the table of that identity; undefined once it is gone. */
export async function nameOfTable(
  deps: TreatmentReads,
  tx: ReadTx,
  at: Readonly<{ companyId: CompanyId; layer: LakeLayer }>,
  tableId: MovedTableId,
): Promise<LakeTableName | undefined> {
  if (at.layer === 'silver') {
    const { templates } = await markedAndTemplatesOf(deps, tx, at.companyId)
    return templates.find((table) => table.id === tableId)?.silverName
  }
  if (at.layer === 'bronze') return undefined
  return (await businessModelsOf(tx)).find((model) => model.id === tableId)?.name
}

/** The version's text reading the new name, or null where the SQL cannot take it. */
function rewritten(version: VersionView, from: TableRef, to: TableRef): Text | null {
  const text = renamedReads(version.sql, from, to.table)
  if (text === null || text.length > TREATMENT_SQL_MAX) return null
  const read = readModelSql(text)
  if (read.kind === 'REFUSED') return null
  const tests = version.tests.map((test) =>
    test.kind === 'RELATIONSHIP' && same(test.to, from)
      ? { ...test, to: { ...test.to, table: to.table } }
      : test,
  )
  return { sql: text, inputs: read.inputs, tests, hash: hashOf(text, read.inputs, tests) }
}

function unrewritable(model: string): never {
  throw new Failure('LAKE_TABLE_MOVE_UNREWRITABLE', { named: { table: `gold.${model}` } })
}

/** The name a table takes in `folder`: its last level under the folder's path. */
export function targetOf(table: LakeTableName, folder: LakeFolder | null): string {
  const base = table.split('__').at(-1) ?? table
  return folder === null ? base : `${folder}__${base}`
}

async function newNameOf(deps: TreatmentReads, tx: ReadTx, at: OfTable, folder: LakeFolder | null) {
  const name = LakeTableName.safeParse(targetOf(at.table, folder))
  if (!name.success) throw new Failure('LAKE_TABLE_NAME_TOO_LONG')
  const { templates } = await markedAndTemplatesOf(deps, tx, at.companyId)
  const business = await businessModelsOf(tx)
  if (folder !== null) {
    const names =
      at.layer === 'silver'
        ? templates.map((table) => table.silverName)
        : business.map((model) => model.name)
    if (!(await lakeFolderExists(tx, at.layer, folder, names)))
      throw new Failure('NOT_FOUND', { details: { reason: 'FOLDER' } })
  }
  const held =
    at.layer === 'silver'
      ? await heldSilverNames(tx)
      : new Set<string>(business.map((model) => model.name))
  if (name.data !== at.table && held.has(name.data)) throw new Failure('LAKE_TABLE_NAME_TAKEN')
  return name.data
}

async function refuseWhileTreating(tx: ReadTx, companyId: CompanyId) {
  const [open] = await tx
    .select({ id: treatmentRun.id })
    .from(treatmentRun)
    .where(and(eq(treatmentRun.companyId, companyId), isNull(treatmentRun.endedAt)))
  if (open !== undefined) throw new Failure('LAKE_TABLE_MOVE_TREATING')
}

/** Everything a move writes, or the refusal: read before the move is noted and again when the note is ended. */
export async function planOf(
  deps: TreatmentReads,
  tx: CommandTx,
  at: OfTable,
  folder: LakeFolder | null,
) {
  if (at.layer === 'bronze') throw new Failure('LAKE_TABLE_MOVE_BRONZE')
  const found = await tableAt(deps, tx, at)
  // A copy's table leaves with its connection, so a move of one being disconnected is refused.
  if (found.layer === 'silver')
    await refuseRemoving(tx, { companyId: at.companyId, connectionId: found.connectionId })
  const name = await newNameOf(deps, tx, at, folder)
  if (name === at.table) return { found, name, readers: [] }
  await refuseWhileTreating(tx, at.companyId)
  const from = TableRef.parse(at)
  const to = TableRef.parse({ layer: at.layer, table: name })
  const readers = []
  for (const { id, name: reader, active, proposal } of readersOf(
    await businessModelsOf(tx),
    from,
  )) {
    async function rewriteOf(version: typeof active) {
      if (version === null) return null
      const [row] = await tx
        .select({ proposedBy: treatmentVersion.proposedBy })
        .from(treatmentVersion)
        .where(and(eq(treatmentVersion.modelId, id), eq(treatmentVersion.number, version.number)))
      if (row === undefined) return null
      const text = rewritten(version, from, to) ?? unrewritable(reader)
      return { proposedBy: row.proposedBy, text, changes: readsIt(version, from) }
    }
    readers.push({
      id,
      name: reader,
      active: await rewriteOf(active),
      proposal: await rewriteOf(proposal),
    })
  }
  return { found, name, readers }
}

export type Plan = Awaited<ReturnType<typeof planOf>>

/**
 * The readers' new versions. The active one's is approved by who moved the table, since only a name
 * changed; an open proposal is written again after it, still its author's, so it stays the newest.
 */
async function writeReaders(tx: CommandTx, at: OfTable, plan: Plan) {
  const renamed = {
    from: { layer: at.layer, table: at.table },
    to: { layer: at.layer, table: plan.name },
  }
  for (const { id, active, proposal } of plan.readers) {
    const [newest] = await tx
      .select({ number: treatmentVersion.number })
      .from(treatmentVersion)
      .where(eq(treatmentVersion.modelId, id))
      .orderBy(desc(treatmentVersion.number))
      .limit(1)
    let number = newest?.number ?? 0
    const row = { modelId: id, companyId: at.companyId, renamed }
    const moved = active?.changes === true
    if (moved) {
      number += 1
      await tx.insert(treatmentVersion).values({
        ...row,
        ...active.text,
        id: randomUUID(),
        number,
        proposedBy: at.person,
        proposedAt: sql`now()`,
        approvedBy: at.person,
        approvedAt: sql`now()`,
      })
    }
    if (proposal !== null && (moved || proposal.changes))
      await tx.insert(treatmentVersion).values({
        ...row,
        ...proposal.text,
        id: randomUUID(),
        number: number + 1,
        proposedBy: proposal.proposedBy,
        proposedAt: sql`now()`,
      })
  }
}

/**
 * A table's runs are kept by its model name, so they take the new one with it, and the table keeps
 * its rows and history. A run that already recorded the new name keeps that record, and this one
 * stays under the old name.
 */
async function renameRuns(tx: CommandTx, at: OfTable, name: LakeTableName) {
  const recorded = tx
    .select({ runId: treatmentModelRun.runId })
    .from(treatmentModelRun)
    .where(eq(treatmentModelRun.name, modelNameOf(at.layer, name)))
  await tx
    .update(treatmentModelRun)
    .set({ name: modelNameOf(at.layer, name) })
    .where(
      and(
        eq(treatmentModelRun.companyId, at.companyId),
        eq(treatmentModelRun.name, modelNameOf(at.layer, at.table)),
        notInArray(treatmentModelRun.runId, recorded),
      ),
    )
}

export async function write(tx: CommandTx, at: OfTable, plan: Plan) {
  await writeReaders(tx, at, plan)
  await renameRuns(tx, at, plan.name)
  // The old name stays as a forward to the table, which the address that names it follows.
  await tx.insert(treatmentMovedTable).values({
    id: randomUUID(),
    companyId: at.companyId,
    layer: plan.found.layer,
    oldName: at.table,
    tableId: plan.found.id,
    movedAt: sql`now()`,
  })
  if (plan.found.layer === 'silver') {
    const own = plan.name === plan.found.copyName ? null : plan.name
    await renameSilverTable(tx, plan.found.id, own)
    return
  }
  await tx
    .update(treatmentModel)
    .set({ name: plan.name })
    .where(eq(treatmentModel.id, plan.found.id))
}

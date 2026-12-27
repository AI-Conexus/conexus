import type {
  ConnectionId,
  LakeColumnKind,
  LakeRunId,
  LakeTableName,
  LakeTableTotals,
} from '@conexus/contracts'
import { and, desc, eq, isNotNull, notInArray, sql } from 'drizzle-orm'
import type { CommandTx, CompanyScope } from '../../../infra/database/database.ts'
import { lastWritingRounds } from './lake-marked.ts'
import { lakeRun, lakeTable, lakeTableRun } from './schema.ts'

/** One table's counts in a round, as the task's result carries them. */
export type RunTableCounts = Readonly<{
  name: LakeTableName
  read: number
  written: number
  rounded: number
  rows: number | null
  /** Absent: leave the column; null: the round changed the table and its size is unknown. */
  bytes?: number | null | undefined
  whole: boolean
  applied?: boolean | undefined
  totals?: LakeTableTotals | null | undefined
  /** A database table's columns; absent for the kit's and from an older image. */
  columns?: readonly Readonly<{ name: string; type: LakeColumnKind['type'] }>[] | undefined
  startedAt?: string | null | undefined
  endedAt?: string | null | undefined
}>

const RUNS_KEPT = 100

function instantOf(said: string | null | undefined): Date | null {
  return said ? new Date(said) : null
}

/** The columns the lake took with this round; nothing for a table that carries none. */
function columnsWritten({ applied, columns }: RunTableCounts) {
  if (applied !== true || columns === undefined) return {}
  return { columns: columns.map((column) => ({ ...column, description: null })) }
}

/**
 * The winning close's counts on each table, and the connection's 100 newest rounds kept. An older
 * one stays while its parameter may be in AWS, since the row is what the Hub deletes it by, or while
 * it is a table's last write, which is all that says when the table was written.
 */
export async function counted(
  tx: CommandTx,
  a: Readonly<{
    at: CompanyScope
    connectionId: ConnectionId
    run: LakeRunId
    /** An interrupted round is not a table's last round. */
    interrupted: boolean
    tables: readonly RunTableCounts[]
  }>,
) {
  const lastRunId = a.interrupted ? sql`${lakeTable.lastRunId}` : a.run
  for (const counts of a.tables) {
    const [table] = await tx
      .update(lakeTable)
      .set({
        rows: sql`coalesce(${counts.rows}::bigint, ${lakeTable.rows})`,
        ...(counts.bytes === undefined ? {} : { bytes: counts.bytes }),
        ...columnsWritten(counts),
        lastRunId,
        // The whole read a returned table owes is done once the lake applied it.
        ...(counts.applied === true
          ? { sourceState: sql`nullif(${lakeTable.sourceState}, 'RETURNED')` }
          : {}),
      })
      .where(and(eq(lakeTable.connectionId, a.connectionId), eq(lakeTable.name, counts.name)))
      .returning({
        id: lakeTable.id,
        rows: lakeTable.rows,
        source: lakeTable.sourceTable,
        label: lakeTable.label,
      })
    if (table === undefined) continue
    await tx.insert(lakeTableRun).values({
      runId: a.run,
      tableId: table.id,
      tableName: counts.name,
      sourceTable: table.source,
      tableLabel: table.label,
      companyId: a.at.companyId,
      read: counts.read,
      written: counts.written,
      rows: table.rows ?? 0,
      whole: counts.whole,
      startedAt: instantOf(counts.startedAt),
      endedAt: instantOf(counts.endedAt),
      applied: counts.applied ?? false,
      sourceBefore: counts.totals?.before ?? null,
      sourceAfter: counts.totals?.after ?? null,
      sourceLake: counts.totals?.lake ?? null,
    })
  }
  const kept = tx
    .select({ id: lakeRun.id })
    .from(lakeRun)
    .where(eq(lakeRun.connectionId, a.connectionId))
    .orderBy(desc(lakeRun.startedAt))
    .limit(RUNS_KEPT)
  const writing = lastWritingRounds(tx, eq(lakeRun.connectionId, a.connectionId)).as('writing')
  await tx
    .delete(lakeRun)
    .where(
      and(
        eq(lakeRun.connectionId, a.connectionId),
        isNotNull(lakeRun.endedAt),
        eq(lakeRun.parameterLeft, false),
        notInArray(lakeRun.id, kept),
        notInArray(lakeRun.id, tx.select({ id: writing.runId }).from(writing)),
      ),
    )
}

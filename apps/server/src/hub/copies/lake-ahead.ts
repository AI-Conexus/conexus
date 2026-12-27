import type { CompanyId, ConnectionId, LakeCopyState } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { LakeStacks } from '../../infra/aws/aws.ts'
import { StackName, stackName } from '../../infra/aws/aws.ts'
import type { CommandTx, Writer } from '../../infra/database/database.ts'
import type { Edit } from '../../infra/edit/edit.ts'
import type { CopySource } from '../../modules/connectors/index.ts'
import { refuseRemoving } from '../../modules/connectors/index.ts'
import { lakeOf } from './lake-close.ts'
import { lakeTable } from './tables.ts'

type AheadDeps = Readonly<{
  source: Pick<CopySource, 'storedCounts'>
  stacks: Pick<LakeStacks, 'status'>
  treatable: ReadonlySet<string>
}>

type Of = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/**
 * What a save learns in the transaction that first admits it, so what it asks outside can start at
 * once (card #2423): whether a table is still to be dropped, and, when it marks a new one, the
 * lake's stack, asked while the save reads the rest. The write reads all of it again.
 */
export type Ahead = Readonly<{
  dropping: boolean
  stack: Readonly<{ name: StackName; status: ReturnType<LakeStacks['status']> }> | null
  /** The source's kept column counts, read once for the whole save. */
  columns: () => ReturnType<CopySource['storedCounts']>
}>

async function lookedAhead(tx: CommandTx, at: Of, sent: Edit<LakeCopyState>['sent']) {
  await refuseRemoving(tx, at)
  const rows = await tx
    .select({ source: lakeTable.sourceTable, unmarkedAt: lakeTable.unmarkedAt })
    .from(lakeTable)
    .where(eq(lakeTable.connectionId, at.connectionId))
  const marked = new Set(rows.flatMap((row) => (row.unmarkedAt === null ? [row.source] : [])))
  const marks = sent.set.tables?.some((table) => !marked.has(table.source)) === true
  return {
    dropping: rows.some((row) => row.unmarkedAt !== null),
    lake: marks ? await lakeOf(tx, at.companyId) : null,
  }
}

function aheadOf(
  deps: AheadDeps,
  at: Of,
  { dropping, lake }: Awaited<ReturnType<typeof lookedAhead>>,
): Ahead {
  let stack: Ahead['stack'] = null
  if (lake !== null && lake.ready && deps.treatable.has(lake.template)) {
    const name = StackName.parse(stackName(lake.lakeId))
    stack = { name, status: deps.stacks.status(lake.where, name) }
  }
  let columns: ReturnType<CopySource['storedCounts']> | undefined
  return {
    dropping,
    stack,
    columns: () => {
      columns ??= deps.source.storedCounts(at)
      return columns
    },
  }
}

/** The save's admission, then what it asks outside started, out of the transaction (data D22). */
export function lookAheadWith(deps: AheadDeps) {
  return async (at: Of, edit: Edit<LakeCopyState>, write: Writer): Promise<Ahead> =>
    aheadOf(deps, at, await write((tx) => lookedAhead(tx, at, edit.sent)))
}

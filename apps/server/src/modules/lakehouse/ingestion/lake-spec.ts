import type { Dataset } from '@conexus/app-contract'
import type { ColumnsChanged, ConnectionId } from '@conexus/contracts'
import { dataSchema, LakeTableName, SourceTableId } from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { PublicationsOf } from '../../../hub/apps/public.ts'
import type { Where } from '../../../infra/aws/aws.ts'
import { runPublishKey, runResultObject, stateBucketName } from '../../../infra/aws/aws.ts'
import type { Database } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import type { CopyColumn, CopySource, DictionaryRead } from '../../connectors/index.ts'
import type { CompanyScope } from './lake-close.ts'
import { lakeOf } from './lake-close.ts'
import type { PublishTable } from './lake-task.ts'
import { CopyTaskSpec, PublishPlan, specText } from './lake-task.ts'
import type { LakeTableSourceState } from './schema.ts'
import { lakeCopy, lakeRun, lakeTable, stillMarked } from './schema.ts'

type MarkedTable = Readonly<{
  source: SourceTableId
  name: LakeTableName
  /** No round carried it yet: it is read whole, on the bigger machine. */
  firstLoad: boolean
  /** Where the source keeps a table of an account; null for any other. */
  place: string | null
}>

/** A connection's copy as a start reads it: the start date, the marked tables and the company's lake. */
export type CopyRead = Readonly<{
  startDate: string | null
  tables: readonly MarkedTable[]
  lake: Awaited<ReturnType<typeof lakeOf>>
}>

/** A round being started: whose, which, and what the person asked of it (`RunLakeCopy`). */
export type Started = Readonly<{
  at: CompanyScope
  connection: ConnectionId
  run: string
  order: number
  whole: boolean
  mayEmpty?: SourceTableId | undefined
  /** Ler de novo on one table: it alone is read whole, from its start. */
  wholeTable?: SourceTableId | undefined
  copy: CopyRead
}>

export function isFirstLoad(table: Pick<typeof lakeTable.$inferSelect, 'lastRunId'>): boolean {
  return table.lastRunId === null
}

export async function readCopy(database: Database, at: CompanyScope, connection: ConnectionId) {
  return database.read(at, async (tx): Promise<CopyRead | null> => {
    const [copy] = await tx
      .select({ startDate: lakeCopy.startDate })
      .from(lakeCopy)
      .where(eq(lakeCopy.connectionId, connection))
    if (copy === undefined) return null
    const rows = await tx
      .select({
        source: lakeTable.sourceTable,
        name: lakeTable.name,
        lastRunId: lakeTable.lastRunId,
        place: lakeTable.place,
      })
      .from(lakeTable)
      .where(and(eq(lakeTable.connectionId, connection), stillMarked))
    const tables = rows.map((row) => ({
      source: SourceTableId.parse(row.source),
      name: LakeTableName.parse(row.name),
      firstLoad: isFirstLoad(row),
      place: row.place,
    }))
    return { startDate: copy.startDate, tables, lake: await lakeOf(tx, at.companyId) }
  })
}

/** What the dictionary said of one table. */
export type DictionaryAnswer<Columns = readonly CopyColumn[]> =
  | Readonly<{ kind: 'FOUND'; columns: Columns }>
  | Readonly<{ kind: 'MISSING' }>
  | Readonly<{ kind: 'UNANSWERED' }>

export function dictionaryAnswer<Columns>(
  read: DictionaryRead<Columns>,
  source: string,
): DictionaryAnswer<Columns> {
  if (read.kind !== 'READ') return { kind: 'UNANSWERED' }
  const columns = read.columns.get(source)
  if (columns !== undefined) return { kind: 'FOUND', columns }
  // A complete read lists every table there is.
  const gone = read.complete === true || read.missing.has(source)
  return gone ? { kind: 'MISSING' } : { kind: 'UNANSWERED' }
}

/** A table's `source_state` after a start's dictionary read; only a round's close clears `RETURNED`. */
function stateAfter(
  before: LakeTableSourceState | null,
  said: DictionaryAnswer['kind'],
): LakeTableSourceState | null {
  switch (said) {
    case 'MISSING':
      return 'MISSING'
    case 'FOUND':
      return before === 'MISSING' ? 'RETURNED' : before
    case 'UNANSWERED':
      return before
    default:
      return said satisfies never
  }
}

const NamedColumns = z.array(z.object({ name: z.string() }))

/**
 * Which columns of a table of an account entered and left since the columns it kept, so the screen
 * says the header changed; null when they are the same, or none were kept yet.
 */
function headerChangeOf(
  kept: unknown,
  now: readonly CopyColumn[],
  order: number,
): ColumnsChanged | null {
  const before = NamedColumns.parse(kept ?? []).map(({ name }) => name)
  if (before.length === 0) return null
  const after = now.map(({ name }) => name)
  const added = after.filter((name) => !before.includes(name))
  const removed = before.filter((name) => !after.includes(name))
  if (added.length === 0 && removed.length === 0) return null
  return { at: new Date(order).toISOString(), added, removed }
}

/** What a round's read of the dictionary leaves on a marked table. */
function keptAfter(
  kept: Readonly<{ state: LakeTableSourceState | null; columns: unknown }> | undefined,
  answer: DictionaryAnswer,
  table: Readonly<{ account: boolean; order: number }>,
) {
  const sourceState = stateAfter(kept?.state ?? null, answer.kind)
  if (answer.kind !== 'FOUND') return { sourceState }
  const changed = table.account ? headerChangeOf(kept?.columns, answer.columns, table.order) : null
  const header = changed === null ? {} : { headerChange: changed }
  return { sourceState, columns: answer.columns, ...header }
}

export type RoundPlan = Readonly<{
  /** The marked tables the round reads; `returned` owes a whole read until a close applies it. */
  tables: readonly (MarkedTable & Readonly<{ returned: boolean }>)[]
  /** The marked tables out of the round: the dictionary answered without them, or they were missing before and it did not answer. */
  missing: readonly SourceTableId[]
}>

/** A failed round is tried again unless a person asked it of one table, or it carries a first load. */
export function mayRetry(
  asked: Pick<Started, 'mayEmpty' | 'wholeTable'>,
  tables: readonly MarkedTable[],
): boolean {
  const ofOneTable = asked.mayEmpty !== undefined || asked.wholeTable !== undefined
  return !ofOneTable && !tables.some((table) => table.firstLoad)
}

/** What the dictionary reading says when the round cannot go on. */
export type Unread = Extract<
  Awaited<ReturnType<CopySource['columns']>>,
  { kind: 'NOT_SERVED' | 'LOGIN_REFUSED' }
>

/**
 * The start's read of the dictionary, written in one transaction: the columns for the screen (the
 * kept ones stay when it does not answer), each table's `source_state`, and whether the round is
 * tried again, by the tables it carries. Answers the round's plan, or why it cannot go on, nothing
 * written: the copy cannot read the source, or the source refused the login.
 */
export async function writeColumns(
  deps: { database: Database; source: CopySource; log: FailureLog },
  started: Started,
): Promise<(RoundPlan & { kind?: never }) | Unread> {
  const { at, connection, copy } = started
  const read = await deps.source.columns(
    { companyId: at.companyId, connectionId: connection },
    { marked: copy.tables, onlyMarked: true },
  )
  if (read.kind === 'NOT_SERVED') {
    const said = { companyId: at.companyId, connectionId: connection, reason: read.reason }
    deps.log.info(said, 'COPY_SOURCE_NOT_SERVED')
    return read
  }
  if (read.kind === 'LOGIN_REFUSED') return read
  const said = copy.tables.map((table) => ({
    table,
    answer: dictionaryAnswer(read, table.source),
  }))
  const ofAccount = new Set(read.kind === 'READ' ? read.tables?.map(({ source }) => source) : [])
  const plan = await deps.database.command(at, async (tx): Promise<RoundPlan> => {
    const rows = await tx
      .select({
        source: lakeTable.sourceTable,
        state: lakeTable.sourceState,
        columns: lakeTable.columns,
      })
      .from(lakeTable)
      .where(and(eq(lakeTable.connectionId, connection), stillMarked))
    const before = new Map(rows.map((row) => [row.source, row]))
    const tables: RoundPlan['tables'][number][] = []
    const missing: SourceTableId[] = []
    for (const { table, answer } of said) {
      const after = keptAfter(before.get(table.source), answer, {
        account: ofAccount.has(table.source),
        order: started.order,
      })
      await tx
        .update(lakeTable)
        .set(after)
        .where(and(eq(lakeTable.connectionId, connection), eq(lakeTable.sourceTable, table.source)))
      if (after.sourceState === 'MISSING') missing.push(table.source)
      else tables.push({ ...table, returned: after.sourceState === 'RETURNED' })
    }
    await tx
      .update(lakeRun)
      .set({ retryable: mayRetry(started, tables) })
      .where(eq(lakeRun.id, started.run))
    return { tables, missing }
  })
  const fields = { companyId: at.companyId, connectionId: connection }
  const kept = said.filter(({ answer }) => answer.kind === 'UNANSWERED').length
  if (kept > 0) deps.log.info({ ...fields, tables: kept }, 'COPY_COLUMNS_KEPT')
  if (plan.missing.length > 0)
    deps.log.info(
      { ...fields, runId: started.run, tables: plan.missing.length, sources: plan.missing.join() },
      'COPY_TABLES_MISSING',
    )
  return plan
}

/** What the alias's shadow is called: `__` ends no alias (`DataAlias`). */
const SHADOW_SUFFIX = '__cx'

/**
 * The window's first day (N3, card D5): the first of the month `months - 1` months before the
 * round's start, on the Hub database's clock, once for every table and app of the round.
 */
function sinceOf(window: Dataset['window'], order: number): PublishTable['since'] {
  if (window === undefined) return null
  const start = new Date(order)
  const first = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() - (window.months - 1), 1)
  return { column: window.column, from: new Date(first).toISOString().slice(0, 10) }
}

/** The round's publication: the publisher's address for the spec, and the plan for its object. */
async function publishOf(
  deps: { publications: PublicationsOf },
  started: Started,
  carried: RoundPlan['tables'],
  where: Where,
): Promise<Readonly<{ address: string; key: string; plan: PublishPlan }> | null> {
  const names = carried.map((table) => table.name)
  const found = await deps.publications(started.at, names)
  if (found === null) return null
  const tables = found.datasets.map(({ projectId, dataset }) => ({
    lake: LakeTableName.parse(dataset.table),
    schema: dataSchema(projectId),
    table: dataset.alias,
    shadow: `${dataset.alias}${SHADOW_SUFFIX}`,
    columns: [...dataset.columns],
    since: sinceOf(dataset.window, started.order),
  }))
  const key = runPublishKey(where.company, started.run)
  const plan = PublishPlan.parse({ tables })
  return { address: found.database.reveal(), key, plan }
}

/** Read whole from its start, its stopping point forgotten first. */
function fromTheStart(started: Started, table: RoundPlan['tables'][number]): boolean {
  return started.whole || table.source === started.wholeTable || table.returned
}

function specTables(started: Started, carried: RoundPlan['tables']) {
  return carried.map((table) => {
    const confirmedEmpty = table.source === started.mayEmpty
    const whole = table.firstLoad || confirmedEmpty || fromTheStart(started, table)
    return {
      source: table.source,
      name: table.name,
      whole,
      ...(confirmedEmpty ? { mayEmpty: true } : {}),
      ...(table.place === null ? {} : { place: table.place }),
    }
  })
}

type RoundSpec =
  | Extract<Awaited<ReturnType<CopySource['open']>>, { kind: 'FAILED' }>
  | Readonly<{
      kind: 'SPEC'
      spec: string
      reread: readonly LakeTableName[]
      publish: Readonly<{ key: string; plan: PublishPlan }> | null
    }>

/**
 * The round's spec, the one value the task receives: the tables of its plan with the name and
 * `whole` of each (a first load, a round that reads every table whole, a table a person said is
 * empty, since only a whole read can say so, the one table a person asked to read again, or a
 * table that came back to the source), the start date in
 * every round, and the connection's login opened from its seal (S8). Null: the connection left. FAILED:
 * the source gave no login, so the round ends there.
 */
export async function specOf(
  deps: { source: CopySource; publications: PublicationsOf },
  started: Started,
  carried: RoundPlan['tables'],
  lake: Readonly<{ where: Where; bucket: string }>,
): Promise<RoundSpec | null> {
  const { at, connection, copy } = started
  const opened = await deps.source.open({ companyId: at.companyId, connectionId: connection })
  if (opened.kind === 'GONE') return null
  if (opened.kind === 'FAILED') return opened
  const publish = await publishOf(deps, started, carried, lake.where)
  const { region, account } = lake.where
  const spec = CopyTaskSpec.parse({
    version: 1,
    runId: started.run,
    attempt: 1,
    order: started.order,
    companyId: at.companyId,
    connector: opened.connector,
    connectionId: connection,
    account: opened.account,
    startDate: copy.startDate,
    ...(opened.source === undefined ? {} : { source: opened.source }),
    credential: opened.credential,
    tables: specTables(started, carried),
    lake: { bucketArn: `arn:aws:s3tables:${region}:${account}:bucket/${lake.bucket}`, region },
    resultObject: runResultObject(lake.where, started.run),
    publish:
      publish === null
        ? null
        : {
            database: publish.address,
            plan: `s3://${stateBucketName(account, region)}/${publish.key}`,
          },
  })
  return {
    kind: 'SPEC',
    spec: specText(spec),
    reread: carried.filter((table) => fromTheStart(started, table)).map((table) => table.name),
    publish: publish === null ? null : { key: publish.key, plan: publish.plan },
  }
}

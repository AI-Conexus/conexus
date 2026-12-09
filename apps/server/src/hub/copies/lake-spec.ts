import type { Dataset } from '@conexus/app-contract'
import type { ConnectionId } from '@conexus/hub-api'
import { dataSchema, LakeTableName, SourceTableId } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { Where } from '../../platform/aws.ts'
import { runPublishKey, runResultObject, stateBucketName } from '../../platform/aws.ts'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { PublicationsOf } from '../apps/public.ts'
import type { CopySource } from '../connectors/public.ts'
import type { CompanyScope } from './lake-close.ts'
import { lakeOf } from './lake-close.ts'
import type { PublishTable } from './lake-task.ts'
import { CopyTaskSpec, PublishPlan } from './lake-task.ts'
import { lakeCopy, lakeTable } from './tables.ts'

type MarkedTable = Readonly<{
  source: SourceTableId
  name: LakeTableName
  /** No round carried it yet: it is read whole, on the bigger machine. */
  firstLoad: boolean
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
      })
      .from(lakeTable)
      .where(eq(lakeTable.connectionId, connection))
    const tables = rows.map((row) => ({
      source: SourceTableId.parse(row.source),
      name: LakeTableName.parse(row.name),
      firstLoad: isFirstLoad(row),
    }))
    return { startDate: copy.startDate, tables, lake: await lakeOf(tx, at.companyId) }
  })
}

/** The dictionary's columns of the marked tables, written for the screen; the kept ones stay when it does not answer. */
export async function writeColumns(
  deps: { database: Database; source: CopySource; log: FailureLog },
  started: Started,
) {
  const { at, connection, copy } = started
  const read = await deps.source.columns({ companyId: at.companyId, connectionId: connection })
  const answered = read.kind === 'READ' ? read.columns : new Map()
  const kept = copy.tables.filter((table) => !answered.has(table.source))
  await deps.database.command(at, async (tx) => {
    for (const table of copy.tables) {
      const found = answered.get(table.source)
      if (found === undefined) continue
      await tx
        .update(lakeTable)
        .set({ columns: found })
        .where(and(eq(lakeTable.connectionId, connection), eq(lakeTable.sourceTable, table.source)))
    }
  })
  if (kept.length > 0)
    deps.log.info(
      { companyId: at.companyId, connectionId: connection, tables: kept.length },
      'COPY_COLUMNS_KEPT',
    )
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
  where: Where,
): Promise<Readonly<{ address: string; key: string; plan: PublishPlan }> | null> {
  const names = started.copy.tables.map((table) => table.name)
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

function readAgain(started: Started, table: MarkedTable): boolean {
  return table.source === started.wholeTable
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
 * The round's spec, the one value the task receives: the tables with the name and `whole` of
 * each (a first load, a round that reads every table whole, a table a person said is empty, since
 * only a whole read can say so, or the one table a person asked to read again), the start date in
 * every round, and the connection's login opened from its seal (S8). Null: the connection left. FAILED:
 * the source gave no login, so the round ends there.
 */
export async function specOf(
  deps: { source: CopySource; publications: PublicationsOf },
  started: Started,
  lake: Readonly<{ where: Where; bucket: string }>,
): Promise<RoundSpec | null> {
  const { at, connection, copy } = started
  const opened = await deps.source.open({ companyId: at.companyId, connectionId: connection })
  if (opened.kind === 'GONE') return null
  if (opened.kind === 'FAILED') return opened
  const publish = await publishOf(deps, started, lake.where)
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
    credential: opened.credential,
    tables: copy.tables.map((table) => {
      const confirmedEmpty = table.source === started.mayEmpty
      const whole = started.whole || table.firstLoad || confirmedEmpty || readAgain(started, table)
      return {
        source: table.source,
        name: table.name,
        whole,
        ...(confirmedEmpty ? { mayEmpty: true } : {}),
      }
    }),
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
    spec: JSON.stringify(spec),
    reread: copy.tables
      .filter((table) => started.whole || readAgain(started, table))
      .map((table) => table.name),
    publish: publish === null ? null : { key: publish.key, plan: publish.plan },
  }
}

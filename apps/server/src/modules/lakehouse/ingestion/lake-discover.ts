import { randomUUID } from 'node:crypto'
import type { CompanyId, ConnectorId, DatabaseStatus, LakeRunId } from '@conexus/contracts'
import { ConnectionId, LakeRunFailureCode, LakeRunId as LakeRunIdSchema } from '@conexus/contracts'
import { and, desc, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import type { LakeId, Where } from '../../../infra/aws/aws.ts'
import { bucketName, runResultObject, writerRoleArn } from '../../../infra/aws/aws.ts'
import type { CommandTx, CompanyScope, Database, ReadTx } from '../../../infra/database/database.ts'
import { databaseFailure, violatedConstraint } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import { logFailure } from '../../../infra/failure.ts'
import { currentTraceParent } from '../../../infra/tracing/trace.ts'
import type { CopySource, DatabaseOpened } from '../../connectors/index.ts'
import { isRemoving } from '../../connectors/index.ts'
import { companyScope, lakeOf, openRoundOf } from './lake-close.ts'
import { CopyTaskSpec } from './lake-task.ts'
import { lakeCopy, lakeRun } from './schema.ts'

/**
 * A database connection's copy exists from its first discovery, with no table and no interval, since
 * a round belongs to a copy.
 */
async function ensureCopy(
  tx: CommandTx,
  at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>,
  connectorId: ConnectorId,
): Promise<void> {
  await tx
    .insert(lakeCopy)
    .values({
      ...at,
      connectorId,
      interval: 'MANUAL',
      createdAt: sql`statement_timestamp()`,
    })
    .onConflictDoNothing()
}

type OfConnection = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/** A discovery round's spec: the login and the reach, no table to copy and nothing to publish. */
function discoverySpec(
  opened: Extract<DatabaseOpened, { kind: 'OPENED' }>,
  round: Readonly<{
    run: LakeRunId
    order: number
    companyId: CompanyId
    connectionId: ConnectionId
  }>,
  lake: Readonly<{ where: Where; bucket: string }>,
): string {
  const { region, account } = lake.where
  return JSON.stringify(
    CopyTaskSpec.parse({
      version: 1,
      runId: round.run,
      attempt: 1,
      order: round.order,
      companyId: round.companyId,
      connector: opened.connector,
      connectionId: round.connectionId,
      account: null,
      startDate: null,
      discover: true,
      source: opened.source,
      credential: opened.credential,
      tables: [],
      lake: { bucketArn: `arn:aws:s3tables:${region}:${account}:bucket/${lake.bucket}`, region },
      resultObject: runResultObject(lake.where, round.run),
      publish: null,
    }),
  )
}

/** The state of each connection's last discovery round since it was linked; one that ended well says nothing. */
async function discoveryStates(
  tx: ReadTx,
  linkedAt: ReadonlyMap<ConnectionId, Date>,
): Promise<ReadonlyMap<string, DatabaseStatus['discovery']>> {
  const states = new Map<string, DatabaseStatus['discovery']>()
  if (linkedAt.size === 0) return states
  const rows = await tx
    .selectDistinctOn([lakeRun.connectionId], {
      connectionId: lakeRun.connectionId,
      startedAt: lakeRun.startedAt,
      endedAt: lakeRun.endedAt,
      code: lakeRun.code,
    })
    .from(lakeRun)
    .where(and(eq(lakeRun.discovery, true), inArray(lakeRun.connectionId, [...linkedAt.keys()])))
    .orderBy(lakeRun.connectionId, desc(lakeRun.startedAt))
  for (const row of rows) {
    // A round from before "Conectar de novo" read with a login that is gone.
    const since = linkedAt.get(ConnectionId.parse(row.connectionId))
    if (since === undefined || row.startedAt < since) continue
    if (row.endedAt === null) states.set(row.connectionId, { kind: 'RUNNING' })
    else if (row.code !== null)
      states.set(row.connectionId, { kind: 'FAILED', code: LakeRunFailureCode.parse(row.code) })
  }
  return states
}

export type DiscoveryAnswer = 'QUEUED' | 'RUN_OPEN' | 'LAKE_NOT_READY' | 'GONE' | 'REMOVING'

/** The discovery round opened beside the copy's: its own row, never a retry nor a taken try. */
async function openedDiscovery(
  deps: StarterDeps,
  at: CompanyScope,
  connection: ConnectionId,
  connectorId: ConnectorId,
) {
  const run = LakeRunIdSchema.parse(randomUUID())
  try {
    return await deps.database.command(at, async (tx) => {
      const of = { companyId: at.companyId, connectionId: connection }
      if (await isRemoving(tx, of)) return 'REMOVING'
      await ensureCopy(tx, of, connectorId)
      const [inserted] = await tx
        .insert(lakeRun)
        .values({
          id: run,
          companyId: at.companyId,
          connectionId: connection,
          whole: false,
          discovery: true,
          attempt: 1,
          retryable: false,
          traceParent: currentTraceParent(),
          startedAt: sql`statement_timestamp()`,
        })
        .returning({ startedAt: lakeRun.startedAt })
      if (inserted === undefined) throw new Error('the insert of the round returned no row')
      return { run, order: inserted.startedAt.getTime() }
    })
  } catch (error) {
    if (violatedConstraint(error) === 'lake_run_open_key') return 'RUN_OPEN'
    throw error
  }
}

type StarterDeps = Readonly<{
  database: Database
  source: Pick<CopySource, 'openDatabase'>
  watch: Readonly<{ opened(companyId: CompanyId, run: LakeRunId): void }>
  log: FailureLog
}>

/** The line of starts, which `lake-run.ts` owns: a sweep of what was left, then this round's turn. */
type StartLine = Readonly<{
  sweep(at: CompanyScope, connection: ConnectionId, where: Where): Promise<unknown>
  launch(
    started: Readonly<{ at: CompanyScope; connection: ConnectionId; run: LakeRunId }>,
    launching: Launching,
  ): Promise<unknown>
  starting: Set<string>
  pending: Set<Promise<void>>
}>

type Launching = Readonly<{
  where: Where & { lake: LakeId }
  writer: string
  spec: string
  large: boolean
}>

/** The round's turn in the line, waited for by nobody but `idle`. */
function queued(
  deps: StarterDeps,
  line: StartLine,
  started: Parameters<StartLine['launch']>[0],
  launching: Launching,
): void {
  line.starting.add(started.run)
  const job: Promise<void> = line
    .launch(started, launching)
    .then(() => undefined)
    .catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
    .finally(() => {
      line.starting.delete(started.run)
      line.pending.delete(job)
    })
  line.pending.add(job)
}

/** Whether a reading other than `before` holds the connection's open place. */
async function readingSince(
  tx: ReadTx,
  connection: ConnectionId,
  before: string,
): Promise<boolean> {
  const [open] = await tx
    .select({ id: lakeRun.id })
    .from(lakeRun)
    .where(
      and(
        eq(lakeRun.connectionId, connection),
        eq(lakeRun.discovery, true),
        isNull(lakeRun.endedAt),
        ne(lakeRun.id, before),
      ),
    )
  return open !== undefined
}

/** A database connection's round that lists its tables (criterion 19). */
export function discoveryStarter(deps: StarterDeps, line: StartLine) {
  return async function iniciarDescoberta(
    at: CompanyScope,
    connection: ConnectionId,
  ): Promise<DiscoveryAnswer> {
    const of = { companyId: at.companyId, connectionId: connection }
    const lake = await deps.database.read(at, (tx) => lakeOf(tx, at.companyId))
    if (lake === null || !lake.ready) return 'LAKE_NOT_READY'
    const login = await deps.source.openDatabase(of)
    if (login.kind === 'GONE') return 'GONE'
    const before = await deps.database.read(at, (tx) => openRoundOf(tx, connection))
    await line.sweep(at, connection, lake.where)
    const round = await openedDiscovery(deps, at, connection, login.connector)
    // The sweep of an older round starts the reading owed: that is the one asked for (card #2425).
    if (
      round === 'RUN_OPEN' &&
      before !== undefined &&
      (await deps.database.read(at, (tx) => readingSince(tx, connection, before.id)))
    )
      return 'QUEUED'
    if (typeof round === 'string') return round
    const { run, order } = round
    deps.watch.opened(at.companyId, run)
    const to = { where: lake.where, bucket: bucketName(lake.lakeId) }
    queued(
      deps,
      line,
      { at, connection, run },
      {
        where: { ...lake.where, lake: lake.lakeId },
        writer: writerRoleArn(lake.where.account, lake.lakeId),
        spec: discoverySpec(login, { ...of, run, order }, to),
        large: false,
      },
    )
    deps.log.info({ ...of, runId: run }, 'COPY_DISCOVERY_QUEUED')
    return 'QUEUED'
  }
}

/** The discovery as the connections call it; the runs are read when called, as they are made later. */
export function discoveryOf(
  runs: () => Readonly<{
    iniciarDescoberta: ReturnType<typeof discoveryStarter>
    iniciarRodada: (
      at: CompanyScope,
      connection: ConnectionId,
      cause: 'NOW',
    ) => Promise<Readonly<{ kind: string }>>
  }>,
) {
  return {
    start: ({ companyId, connectionId }: OfConnection) =>
      runs().iniciarDescoberta(companyScope(companyId), connectionId),
    states: discoveryStates,
    copy: ({ companyId, connectionId }: OfConnection) =>
      runs().iniciarRodada(companyScope(companyId), connectionId, 'NOW'),
  }
}

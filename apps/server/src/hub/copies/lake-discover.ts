import type { CompanyId, ConnectionId, DatabaseStatus, LakeRunId } from '@conexus/hub-api'
import { LakeRunFailureCode } from '@conexus/hub-api'
import { and, desc, eq, inArray, sql } from 'drizzle-orm'
import type { Where } from '../../platform/aws.ts'
import { runResultObject } from '../../platform/aws.ts'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import type { DatabaseOpened } from '../connectors/public.ts'
import { CopyTaskSpec } from './lake-task.ts'
import { lakeCopy, lakeRun } from './tables.ts'

/**
 * A database connection's copy exists from its first discovery, with no table and no interval, since
 * a round belongs to a copy.
 */
export async function ensureCopy(
  tx: CommandTx,
  at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>,
  connectorId: string,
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

/** A discovery round's spec: the login and the reach, no table to copy and nothing to publish. */
export function discoverySpec(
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

/** The state of each connection's last discovery round; one that ended well says nothing. */
export async function discoveryStates(
  tx: ReadTx,
  connections: readonly ConnectionId[],
): Promise<ReadonlyMap<string, DatabaseStatus['discovery']>> {
  const states = new Map<string, DatabaseStatus['discovery']>()
  if (connections.length === 0) return states
  const rows = await tx
    .selectDistinctOn([lakeRun.connectionId], {
      connectionId: lakeRun.connectionId,
      endedAt: lakeRun.endedAt,
      code: lakeRun.code,
    })
    .from(lakeRun)
    .where(and(eq(lakeRun.discovery, true), inArray(lakeRun.connectionId, [...connections])))
    .orderBy(lakeRun.connectionId, desc(lakeRun.startedAt))
  for (const row of rows) {
    if (row.endedAt === null) states.set(row.connectionId, { kind: 'RUNNING' })
    else if (row.code !== null)
      states.set(row.connectionId, { kind: 'FAILED', code: LakeRunFailureCode.parse(row.code) })
  }
  return states
}

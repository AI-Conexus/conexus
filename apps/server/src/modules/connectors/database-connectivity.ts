import type { CompanyId, ConnectionId, DatabaseConnectivityKind } from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import type { Bridge, CloudflareBridges } from '../../infra/cloudflare/cloudflare-bridges.ts'
import { BridgeRecord } from '../../infra/cloudflare/cloudflare-bridges.ts'
import type { CommandTx, Database, ReadTx } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import type { OperatorProof } from '../../platform/identity/index.ts'
import { databaseConnectivity } from './schema.ts'

// The one writer of `connectors.database_reach`, and the one reader that makes a `BridgeRecord` of a
// row, so no caller of the Cloudflare adapter names a resource of its own (criterion 41).

export type Reach =
  | Readonly<{ kind: 'DIRECT' }>
  | Readonly<{ kind: 'CLOUDFLARE'; hostname: string; record: BridgeRecord }>

type Row = typeof databaseConnectivity.$inferSelect

function reachOfRow(row: Row): Reach {
  if (row.kind === 'DIRECT') return { kind: 'DIRECT' }
  return {
    kind: 'CLOUDFLARE',
    hostname: row.hostname ?? '',
    record: BridgeRecord.parse(row),
  }
}

export async function reachOf(
  tx: ReadTx,
  companyId: CompanyId,
  connectionId: ConnectionId,
): Promise<Reach | undefined> {
  const [row] = await tx
    .select()
    .from(databaseConnectivity)
    .where(
      and(
        eq(databaseConnectivity.companyId, companyId),
        eq(databaseConnectivity.connectionId, connectionId),
      ),
    )
  return row === undefined ? undefined : reachOfRow(row)
}

export async function reachKinds(
  tx: ReadTx,
  companyId: CompanyId,
): Promise<ReadonlyMap<string, DatabaseConnectivityKind>> {
  const rows = await tx
    .select({ id: databaseConnectivity.connectionId, kind: databaseConnectivity.kind })
    .from(databaseConnectivity)
    .where(eq(databaseConnectivity.companyId, companyId))
  return new Map(rows.map((row) => [row.id, row.kind]))
}

export async function writeReach(
  tx: CommandTx,
  at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>,
  bridge: Bridge | null,
): Promise<void> {
  const row = bridge === null ? null : bridge.record
  await tx.insert(databaseConnectivity).values({
    ...at,
    kind: bridge === null ? 'DIRECT' : 'CLOUDFLARE',
    hostname: bridge?.hostname ?? null,
    tunnelId: row?.tunnelId ?? null,
    dnsRecordId: row?.dnsRecordId ?? null,
    accessAppId: row?.accessAppId ?? null,
    accessPolicyId: row?.accessPolicyId ?? null,
    serviceTokenId: row?.serviceTokenId ?? null,
  })
}

type Of = Readonly<{ admitted: OperatorProof; companyId: CompanyId }>

/**
 * The bridges as a resource outside the company's database (F18): deleting a company removes each
 * bridge and then its row, so a bridge linked while the deletion runs is found by the last
 * transaction's `has` and holds it.
 */
export function bridgesOutside(deps: {
  database: Database
  bridges: CloudflareBridges | null
  log: FailureLog
}) {
  async function bridged(tx: ReadTx, companyId: CompanyId) {
    return tx
      .select()
      .from(databaseConnectivity)
      .where(
        and(
          eq(databaseConnectivity.companyId, companyId),
          eq(databaseConnectivity.kind, 'CLOUDFLARE'),
        ),
      )
  }
  return Object.freeze({
    mayAppear: true,
    has: async (tx: ReadTx, input: Of) => (await bridged(tx, input.companyId)).length > 0,
    async release(input: Of): Promise<'GONE' | 'PENDING'> {
      const scope = {
        kind: 'OPERATOR',
        personId: input.admitted.personId,
        companyId: input.companyId,
      } as const
      const rows = await deps.database.read(scope, (tx) => bridged(tx, input.companyId))
      for (const row of rows) {
        const reach = reachOfRow(row)
        if (reach.kind !== 'CLOUDFLARE') continue
        const removed = await deps.bridges?.remove(reach.record)
        if (removed?.kind !== 'DONE') return 'PENDING'
        await deps.database.command(scope, (tx) =>
          tx
            .delete(databaseConnectivity)
            .where(eq(databaseConnectivity.connectionId, row.connectionId)),
        )
        const fields = { companyId: input.companyId, connectionId: row.connectionId }
        deps.log.info(fields, 'BRIDGE_DELETED')
      }
      return 'GONE'
    },
  })
}

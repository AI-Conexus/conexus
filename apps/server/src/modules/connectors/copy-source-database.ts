import type { DatabaseSource } from '@conexus/connectors'
import type { CompanyId, ConnectionId, ConnectorId } from '@conexus/contracts'
import { ConnectorId as ConnectorIdSchema } from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { open } from '../../infra/crypto/seal.ts'
import type { CompanyScope, ReadTx } from '../../infra/database/database.ts'
import type { CopyColumns } from './copy-columns.ts'
import { databaseTableOf } from './copy-table.ts'
import { reachOf } from './database-connectivity.ts'
import { discoveredOf } from './discovered.ts'
import type { Deps } from './rows.ts'
import { sealContext, sealedOf, sealOf } from './rows.ts'
import { connection } from './schema.ts'

export type Where = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

export function scopeOf({ companyId }: Where): CompanyScope {
  return { kind: 'COMPANY', companyId, personId: null }
}

const Credentials = z.record(z.string(), z.string())

export type DatabaseOpened =
  | Readonly<{ kind: 'GONE' }>
  | Readonly<{
      kind: 'OPENED'
      connector: ConnectorId
      credential: Record<string, string>
      source: Readonly<{
        kind: 'DATABASE'
        dialect: DatabaseSource['dialect']
        reach: Readonly<{ kind: 'DIRECT' }> | Readonly<{ kind: 'CLOUDFLARE'; hostname: string }>
      }>
    }>

/** A database connection's source and the tables its last discovery found; null for any other. */
async function discoveredIn(deps: Deps, tx: ReadTx, at: Where) {
  const [row] = await tx
    .select({ connector: connection.connectorId, name: connection.name })
    .from(connection)
    .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId)))
  const source = deps.databases.find((each) => each.id === row?.connector)
  if (row === undefined || source === undefined) return null
  const found = await discoveredOf(tx, at.connectionId)
  return { source, name: row.name, found }
}

/** A database connection as the copy marks it: the tables its last discovery found; null for any other. */
export async function databaseConnection(deps: Deps, at: Where) {
  const database = await deps.database.read(scopeOf(at), (tx) => discoveredIn(deps, tx, at))
  if (database === null) return null
  const { source, name, found } = database
  return {
    kind: 'FOUND' as const,
    connector: ConnectorIdSchema.parse(source.id),
    name,
    unavailable: null,
    tables: found.filter((each) => each.copyable).map(databaseTableOf),
    uncopyable: found.filter((each) => !each.copyable).map((each) => each.label),
  }
}

/**
 * A database's columns are the task's to read: the tables the discovery lists, each with the columns
 * the lake last wrote, none before its first copy.
 */
export async function databaseColumns(deps: Deps, at: Where): Promise<CopyColumns | null> {
  const database = await deps.database.read(scopeOf(at), async (tx) => {
    const found = await discoveredIn(deps, tx, at)
    return found && { ...found, held: await deps.copiedColumns(tx, at.connectionId) }
  })
  if (database === null) return null
  const listed = database.found.filter((each) => each.copyable)
  const columns = new Map(listed.map((each) => [each.source, database.held.get(each.source) ?? []]))
  return { kind: 'READ', columns, missing: new Set(), complete: true }
}

/** The login and reach of a database connection's round; `GONE` for one that is not a database. */
export async function openDatabase(deps: Deps, at: Where): Promise<DatabaseOpened> {
  return deps.database.read(scopeOf(at), async (tx): Promise<DatabaseOpened> => {
    const [row] = await tx
      .select({ connector: connection.connectorId })
      .from(connection)
      .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId)))
    const source = deps.databases.find((each) => each.id === row?.connector)
    const reach =
      source === undefined ? undefined : await reachOf(tx, at.companyId, at.connectionId)
    if (source === undefined || reach === undefined) return { kind: 'GONE' }
    const context = sealContext({
      id: at.connectionId,
      companyId: at.companyId,
      connector: sealOf(source),
    })
    const plain = open(deps.sealKeys, context, await sealedOf(tx, at.connectionId)).reveal()
    const to =
      reach.kind === 'DIRECT'
        ? ({ kind: 'DIRECT' } as const)
        : ({ kind: 'CLOUDFLARE', hostname: reach.hostname } as const)
    return {
      kind: 'OPENED',
      connector: ConnectorIdSchema.parse(source.id),
      credential: Credentials.parse(JSON.parse(plain)),
      source: { kind: 'DATABASE', dialect: source.dialect, reach: to },
    }
  })
}

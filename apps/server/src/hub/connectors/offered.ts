import type { Operation } from '@conexus/connectors'
import { connectorOf, connectorSkill, portugueseOf } from '@conexus/connectors'
import type { CompanyId, ProjectId } from '@conexus/contracts'
import { ConnectionId } from '@conexus/contracts'
import { and, asc, eq, inArray } from 'drizzle-orm'
import type { ReadTx } from '../../infra/database/database.ts'
import type { NotInRole, ReadAnswer } from './read.ts'
import { usable } from './rows.ts'
import { skillTablesOf } from './skill-tables.ts'
import { connection, projectConnection } from './tables.ts'

/** One conversation turn reads and saves at most this many times; it protects the company's system, counted at the Hub's door, also for code mode. */
export const CONNECTOR_CALLS_PER_TURN = 50
export const TURNS_KEPT = 1000

export type GrantedConnection = Readonly<{
  connectionId: ConnectionId
  connector: string
  name: string
  skill: Readonly<{ name: string; content: string; references: Readonly<Record<string, string>> }>
  reads: readonly Readonly<{ operation: string; label: string; summary: string }>[]
  /** The writes the connector declares (step 24.5): an agent's tool may be one, never a read of the Assistant. */
  writes: readonly Readonly<{ operation: string; label: string; summary: string }>[]
}>

export type ShapedRead =
  | Readonly<{ kind: 'OK'; value: unknown; complete: boolean; rows: number; bytes: number }>
  | Exclude<ReadAnswer, { kind: 'OK' }>
  | Readonly<{ kind: 'NOT_GRANTED' }>
  | NotInRole
export type Spent = Readonly<{ kind: 'CALLS_SPENT' }>

/** The call counts by key (a run, a turn), the oldest forgotten past `turnsKept`; false once a key has spent its 50. */
export function createSpending(turnsKept = TURNS_KEPT): (key: string) => boolean {
  const spent = new Map<string, number>()
  return (key) => {
    const used = (spent.get(key) ?? 0) + 1
    if (used > CONNECTOR_CALLS_PER_TURN) return false
    spent.delete(key)
    spent.set(key, used)
    const [oldest] = spent.keys()
    if (spent.size > turnsKept && oldest !== undefined) spent.delete(oldest)
    return true
  }
}

/** The connections released to a Projeto, in any state: the one place that says which a Projeto received (C26). */
function givenTo(tx: ReadTx, projectId: ProjectId) {
  return inArray(
    connection.id,
    tx
      .select({ id: projectConnection.connectionId })
      .from(projectConnection)
      .where(eq(projectConnection.projectId, projectId)),
  )
}

/**
 * The company's usable connections in the order the model is told of them. Where the reader works in a
 * Projeto only those released to it are offered: the place decides the join, the row is one shape (C26).
 */
export function offeredIn(
  tx: ReadTx,
  ids: Readonly<{ companyId: CompanyId; projectId?: ProjectId }>,
  connectionId?: ConnectionId,
) {
  return tx
    .select({
      id: connection.id,
      connector: connection.connectorId,
      name: connection.name,
      notes: connection.notes,
    })
    .from(connection)
    .where(
      and(
        eq(connection.companyId, ids.companyId),
        usable,
        ids.projectId === undefined ? undefined : givenTo(tx, ids.projectId),
        connectionId === undefined ? undefined : eq(connection.id, connectionId),
      ),
    )
    .orderBy(asc(connection.connectorId), asc(connection.linkedAt))
}

/** The offered connections with the tables each copies to the lake, for the skill the agents read (criterion 85). */
export async function offeredWithTables(
  tx: ReadTx,
  ids: Readonly<{ companyId: CompanyId; projectId?: ProjectId }>,
  connectionId?: ConnectionId,
) {
  const rows = await offeredIn(tx, ids, connectionId)
  const tables = await skillTablesOf(tx, ids.companyId, rows)
  return rows.map((row) => ({ ...row, tables: tables.get(row.id) ?? [] }))
}

/** What the model is told of each row; a row of a connector the kit no longer has is left out. */
function listedOf({ id, label, summary }: Operation<unknown, unknown>) {
  return { operation: id, label: portugueseOf(label), summary: portugueseOf(summary) }
}

export function described(
  rows: Awaited<ReturnType<typeof offeredWithTables>>,
): GrantedConnection[] {
  return rows.flatMap((row) => {
    const connector = connectorOf(row.connector)
    if (connector === undefined) return []
    const reads = [...connector.operations, ...Object.values(connector.readDoor ?? {})]
    return [
      {
        connectionId: ConnectionId.parse(row.id),
        connector: connector.id,
        name: row.name,
        skill: { name: `conexus-${connector.id}`, ...connectorSkill(connector, row.tables) },
        reads: reads.filter((operation) => operation.class === 'read').map(listedOf),
        writes: (connector.writes ?? []).map(listedOf),
      },
    ]
  })
}

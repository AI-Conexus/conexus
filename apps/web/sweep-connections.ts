import {
  Connection,
  getConnection,
  getLakeTablesOfConnection,
  listConnections,
  listLakeCopyRuns,
  listSourceReaders,
} from '@conexus/contracts'
import type { Replies } from './layout-harness.ts'
import { ok } from './layout-harness.ts'
import {
  connectionOf as fixtureOf,
  SANKHYA,
} from './src/features/connectors/utils/test-fixtures.ts'
import { readyLake } from './src/features/connectors/utils/test-lake-fixtures.ts'

let made = 0

/** A connection of the company to the Sankhya, by its own stable id, linked by Ana Lima. */
export function connectionOf(fields: Record<string, unknown> = {}) {
  made += 1
  return Connection.parse({
    ...fixtureOf(),
    id: `00000000-0000-4000-8000-${String(made).padStart(12, '0')}`,
    linkedBy: { id: 'person-ana', name: 'Ana Lima' },
    ...fields,
  })
}

/** The company's connections, which the rail preloads on focus: the Sankhya linked or not. */
export function connectionsPage(
  id: string,
  mayManage: boolean,
  connections: ReturnType<typeof connectionOf>[] = [],
): Replies {
  return {
    [`GET /api/companies/${id}/connections`]: ok(listConnections, {
      connectors: [SANKHYA],
      connections,
      mayManage,
    }),
  }
}

/** One connection's page: the connection, its copy's tables and rounds, and who read its data. */
export function connectionPage(id: string, connection: ReturnType<typeof connectionOf>): Replies {
  const at = `/api/companies/${id}/connections/${connection.id}`
  return {
    [`GET ${at}/lake-copy/runs`]: ok(listLakeCopyRuns, []),
    [`GET ${at}/readers`]: ok(listSourceReaders, []),
    [`GET /api/companies/${id}/connections/${connection.id}`]: ok(getConnection, {
      connection,
      notes: [],
    }),
    ...lakeTablesPage(id, connection),
  }
}

/** The lake tables a connection's page asks for, with nothing copied yet. */
export function lakeTablesPage(
  id: string,
  connection: Pick<ReturnType<typeof connectionOf>, 'id'>,
): Replies {
  return {
    [`GET /api/companies/${id}/connections/${connection.id}/lake-tables`]: ok(
      getLakeTablesOfConnection,
      readyLake(),
    ),
  }
}

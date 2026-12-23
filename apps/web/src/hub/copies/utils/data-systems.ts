import type { Connection, ConnectorEntry, LakeCatalogTable } from '@conexus/hub-api'

/**
 * The connections that are a group of Dados: each that has a table in the list, which the Hub fills
 * with what the person reads; and, for who manages copies, also the ones that work and can copy to
 * the lake (`lakeUnavailable`, the rule the connection's own page follows), which have yet to.
 */
export function connectionsOfData(
  connections: readonly Connection[],
  connectors: readonly ConnectorEntry[],
  tables: readonly LakeCatalogTable[],
  manageCopies: boolean,
): Connection[] {
  return connections.filter(
    (connection) =>
      (manageCopies &&
        connection.state === 'ACTIVE' &&
        connectors.find((one) => one.id === connection.connector)?.lakeUnavailable === null) ||
      tables.some((table) => table.connection?.id === connection.id),
  )
}

/**
 * Whether the company has no system to copy from yet, read from the connections themselves and never
 * from the lake being empty: a linked system whose first copy has not finished is a different state.
 * Unknown (the read still pending or failed) is not "no system".
 */
export function noSystemLinked(
  read: { connections: readonly Connection[]; connectors: readonly ConnectorEntry[] } | undefined,
): boolean {
  return (
    read !== undefined &&
    connectionsOfData(read.connections, read.connectors, [], true).length === 0
  )
}

import type { Connector, ConnectorCategory, Operation } from '@conexus/connectors'
import { CONNECTOR_CATEGORIES, portugueseOf } from '@conexus/connectors'
import type { CatalogSystem, ConnectionId, ConnectorEntry } from '@conexus/contracts'
import { ConnectorId } from '@conexus/contracts'
import type { ConnectorApps } from './apps.ts'
import { isOAuth } from './apps.ts'
import { unavailableFor } from './copy-source.ts'

const EFFECT_OF = { read: 'READ', write: 'WRITE', destructive: 'DESTROY' } as const

/** The door's reads first, then the connector's reads, without its writes; the role kit adds those (code C26). */
export function operationsOf(connector: Connector) {
  return [...Object.values(connector.readDoor ?? {}), ...connector.operations]
}

/** The kit's subjects in its order, each with its operations; the door's reads sit under their subject, marked. */
export function subjectsOf(connector: Connector): ConnectorEntry['subjects'] {
  const door = new Set(Object.values(connector.readDoor ?? {}).map((operation) => operation.id))
  const operations = operationsOf(connector)
  return Object.entries(connector.subjects).map(([id, label]) => ({
    id,
    label,
    operations: operations
      .filter((operation) => operation.subject === id)
      .map((operation) => ({
        id: operation.id,
        label: operation.label,
        summary: operation.summary,
        effect: EFFECT_OF[operation.class],
        door: door.has(operation.id),
      })),
  }))
}

function entryOf({ id, label, summary }: Operation<unknown, unknown>) {
  return { operation: id, label: portugueseOf(label), summary: portugueseOf(summary) }
}

/** A connection as the data contract states it: what the system reads and what it does, by the kit's declaration. */
export function systemOf(
  connector: Connector,
  row: { id: ConnectionId; name: string },
): CatalogSystem {
  return {
    connection: row.id,
    connector: ConnectorId.parse(connector.id),
    name: row.name,
    reads: operationsOf(connector)
      .filter((operation) => operation.class === 'read')
      .map(entryOf),
    actions: (connector.writes ?? []).map((operation) => ({
      ...entryOf(operation),
      effect: EFFECT_OF[operation.class],
    })),
  }
}

/** A type of the kit as the screen reads it: its key and its name. */
export function categoryOf(id: ConnectorCategory): ConnectorEntry['category'] {
  return { id, label: CONNECTOR_CATEGORIES[id] }
}

/** A connector as the screen offers it: its fields by their labels, help and visibility. */
export function connectorEntryOf(connector: Connector, apps: ConnectorApps): ConnectorEntry {
  return {
    id: connector.id,
    name: connector.name,
    version: connector.version,
    category: categoryOf(connector.category),
    summary: connector.summary,
    logo: connector.logo,
    subjects: subjectsOf(connector),
    tables: (connector.tables?.declared ?? []).map(({ group, label, description }) => ({
      subject: group,
      label,
      description,
    })),
    database: null,
    auth: connector.auth.kind,
    available: !isOAuth(connector) || apps.has(connector.id),
    lakeUnavailable: unavailableFor(connector),
    ...(connector.auth.kind === 'oauth2_code' && connector.auth.filePick !== undefined
      ? { filePick: connector.auth.filePick }
      : {}),
    fields:
      connector.auth.kind === 'client_credentials'
        ? Object.entries(connector.auth.fields).map(([name, field]) => ({ name, ...field }))
        : [],
  }
}

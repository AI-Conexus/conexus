import type {
  Connection,
  ConnectionId,
  ConnectorEntry,
  LakeCatalog,
  LakeCatalogTable,
  LakeRun,
} from '@conexus/contracts'
import { LAKE_REFUSED_LOGIN_CODES } from '@conexus/contracts'
import { whenOf } from '../../../platform/dates.ts'
import { i18n } from '../../../platform/i18n.ts'

// What a connection and its last copy say and ask of a person: one table for Integrações, Fontes,
// the connection's page and a run's (card #2425). A refused login asks to connect again; a copy that
// failed for any other cause asks only to copy again.

export type Standing =
  | Readonly<{ kind: 'REMOVING' }>
  /** `since` is when the login was first refused; null for a refusal written before it was kept. */
  | Readonly<{ kind: 'REFUSED'; since: string | null }>
  | Readonly<{ kind: 'COPY_FAILED'; at: string }>
  | Readonly<{ kind: 'FINE' }>

export type Remedy = 'CONNECT_AGAIN' | 'COPY_AGAIN'

/** What Integrações shows of the copies, which its routes read as Fontes does. */
export type CopyFacts = Readonly<{
  /** Each copied connection's last round. */
  lastCopies: ReadonlyMap<ConnectionId, LakeRun | null | undefined>
  /** Whether the person may ask for a copy again. */
  mayCopy: boolean
}>

export function standingOf(
  connection: Pick<Connection, 'state' | 'refusedAt'>,
  lastRun: LakeRun | null | undefined,
): Standing {
  if (connection.state === 'REMOVING') return { kind: 'REMOVING' }
  if (connection.state === 'NEEDS_REAUTH') return { kind: 'REFUSED', since: connection.refusedAt }
  if (lastRun?.outcome === 'ERROR') return { kind: 'COPY_FAILED', at: lastRun.endedAt }
  return { kind: 'FINE' }
}

/**
 * A refused connection's copy that fell on the login, dated by the refusal: a later round that only
 * recorded it made nothing fall again (card #2424).
 */
export function datedRun<R extends LakeRun | null | undefined>(
  run: R,
  connection: Pick<Connection, 'state' | 'refusedAt'> | undefined,
): R {
  if (connection?.state !== 'NEEDS_REAUTH' || connection.refusedAt === null) return run
  if (run?.outcome !== 'ERROR' || !LAKE_REFUSED_LOGIN_CODES.some((code) => code === run.code))
    return run
  return { ...run, endedAt: connection.refusedAt }
}

/** A table of the catalog, with its copy's round dated as `datedRun` dates it. */
export function datedTable<T extends Pick<LakeCatalogTable, 'freshness'>>(
  table: T,
  connection: Pick<Connection, 'state' | 'refusedAt'> | undefined,
): T {
  const { freshness } = table
  if (freshness.kind !== 'COPY') return table
  return { ...table, freshness: { ...freshness, run: datedRun(freshness.run, connection) } }
}

/** The catalog with each table's copy dated as `datedTable` dates it. */
export function datedByRefusal(
  catalog: LakeCatalog,
  connections: readonly Pick<Connection, 'id' | 'state' | 'refusedAt'>[],
): LakeCatalog {
  const byId = new Map(connections.map((one) => [one.id, one]))
  return {
    ...catalog,
    tables: catalog.tables.map((table) =>
      datedTable(table, table.connection === null ? undefined : byId.get(table.connection.id)),
    ),
  }
}

export function remedyOf(standing: Standing): Remedy | null {
  if (standing.kind === 'REFUSED') return 'CONNECT_AGAIN'
  return standing.kind === 'COPY_FAILED' ? 'COPY_AGAIN' : null
}

export function remedyLabel(remedy: Remedy): string {
  return i18n.t(remedy === 'CONNECT_AGAIN' ? 'connectors:reconnect' : 'connectors:remedy.copyAgain')
}

/** What a refusal means depends on how the connector links. */
export function refusedWord(auth: ConnectorEntry['auth']): string {
  return i18n.t(
    auth === 'oauth2_code' ? 'connectors:state.reconnect' : 'connectors:state.keysRefused',
  )
}

/** The words of a state that asks something, with its date and hour; null for one that does not. */
export function standingText(standing: Standing, auth: ConnectorEntry['auth']): string | null {
  if (standing.kind === 'FINE') return null
  if (standing.kind === 'REMOVING') return i18n.t('connectors:state.removing')
  const instant = standing.kind === 'REFUSED' ? standing.since : standing.at
  if (instant === null) return refusedWord(auth)
  const when = whenOf(instant)
  return standing.kind === 'REFUSED'
    ? i18n.t('connectors:state.refusedSince', { state: refusedWord(auth), ...when })
    : i18n.t('connectors:state.copyFailed', when)
}

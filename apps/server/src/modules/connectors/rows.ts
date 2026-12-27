import type { Connector, ConnectorId, DatabaseSource } from '@conexus/connectors'
import type {
  CompanyId,
  Connection,
  ConversationId,
  DatabaseStatus,
  OperationId,
  Person,
  ProjectId,
} from '@conexus/contracts'
import { CONNECTION_STATES, ConnectionId, ConnectionSlug, PersonId } from '@conexus/contracts'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CloudflareBridges } from '../../infra/cloudflare/cloudflare-bridges.ts'
import type { SealKeys } from '../../infra/crypto/seal.ts'
import type { CommandTx, Database, ReadTx } from '../../infra/database/database.ts'
import { memberScope } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { Failure } from '../../infra/failure.ts'
import type { IdentityPorts } from '../../platform/identity/index.ts'
import { personNameColumn } from '../../platform/identity/index.ts'
import type { Consumer } from '../access/index.ts'
import type { ConnectorApps } from './apps.ts'
import type { CopyColumn } from './copy-columns.ts'
import type { Lookup4 } from './database-address.ts'
import type { Executor } from './executor.ts'
import type { Fall } from './key-state.ts'
import type { Limits } from './limits.ts'
import { connection } from './schema.ts'

/** What a live read hands the Registro's writer: names and the outcome, never the value read. */
type LiveReadLine = Readonly<{
  companyId: CompanyId
  personId: PersonId
  by: Consumer | 'app'
  projectId: ProjectId | null
  agentId: null
  threadId: ConversationId | null
  verb: 'LIVE'
  tables: readonly []
  query: null
  connectionId: ConnectionId
  operation: OperationId
  outcome: string
  rows: null
  ms: number
}>

/** The discovery rounds of database connections, which the copies run and the connections read. */
type Discovery = {
  /** Starts a round after a direct link; a lake not ready leaves the connection waiting for Testar. */
  start(
    at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>,
  ): Promise<'QUEUED' | 'RUN_OPEN' | 'LAKE_NOT_READY' | 'GONE' | 'REMOVING'>
  /** The last discovery round of each connection that has one. */
  states(
    tx: ReadTx,
    linkedAt: ReadonlyMap<ConnectionId, Date>,
  ): Promise<ReadonlyMap<string, DatabaseStatus['discovery']>>
  /** Starts the copy of a connection that works again. */
  copy(
    at: Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>,
  ): Promise<Readonly<{ kind: string }>>
}

type CopiedAccounts = Readonly<{
  /** Undefined: no copy. `account` null: the copy is of the login's account. `answered`: already asked about. */
  held(
    tx: ReadTx,
    connectionId: ConnectionId,
  ): Promise<{ account: string | null; answered: string | null } | undefined>
  note(
    tx: CommandTx,
    connectionId: ConnectionId,
    change: Readonly<{
      before: string
      answer?: Readonly<{ account: string; same: boolean; by: PersonId }> | undefined
    }>,
  ): Promise<void>
}>

export type Deps = {
  database: Database
  identity: IdentityPorts
  sealKeys: SealKeys
  executor: Executor
  limits: Limits
  log: FailureLog
  callDeadlineMs: number
  /** The bell's notice that a connection stopped working (`key-state.ts`), handed in by `main.ts`. */
  connectionRefused: (fall: Fall) => Promise<void>
  apps: ConnectorApps
  /** Each connector's double on this machine: the authorization page is placed on it too. */
  origins: ReadonlyMap<ConnectorId, string>
  /** The Hub's address as the browser sees it: the provider sends the person back to it. */
  publicOrigin: string
  /** The connectors the Hub knows: the kit's `CONNECTORS`; a test adds its own. */
  catalog: readonly Connector[]
  /** The database sources the Hub knows: the kit's `DATABASES`. */
  databases: readonly DatabaseSource[]
  /** The bridges' adapter; null without the four `HUB_CLOUDFLARE_BRIDGES_*`. */
  bridges: CloudflareBridges | null
  /** How a name's IPv4 addresses are found; a test injects its own. */
  lookup4: Lookup4
  /** The table discovery rounds, run by the copies (`main.ts` hands it in). */
  discovery: Discovery
  /** The machine's clock; a test injects its own (T20). */
  now: () => Date
  /** The lake copy's last word before the connection goes, inside the transaction that deletes it; handed in by `main.ts` (a subject does not import another's inside). */
  leaveCopy: (
    at: { companyId: CompanyId; connectionId: ConnectionId },
    tx: CommandTx,
  ) => Promise<void>
  /** Which account the connection's copy is of, kept inside the transaction that writes a new login; handed in by `main.ts`. */
  accounts: CopiedAccounts
  /** What the copy owes AWS before that transaction, each delete committed through the person's own door. */
  emptyCopy: (
    at: { companyId: CompanyId; connectionId: ConnectionId },
    door: <T>(work: (tx: CommandTx) => Promise<T>) => Promise<T>,
  ) => Promise<void>
  /** The columns each of a connection's copied tables has in the lake; handed in by `main.ts`. */
  copiedColumns: (
    tx: ReadTx,
    connectionId: ConnectionId,
  ) => Promise<ReadonlyMap<string, readonly CopyColumn[]>>
  /** The one writer of the Registro (`modules/data`), handed in by `main.ts`. */
  recordRead: (line: LiveReadLine) => Promise<'RECORDED' | 'UNRECORDED'>
}

/** The catalog's connector of an id; none when the catalog has no such connector. */
export function connectorIn(deps: Pick<Deps, 'catalog'>, id: string): Connector | undefined {
  return deps.catalog.find((connector) => connector.id === id)
}
/** Who asks: for a call the app, the Builder or the Assistant makes, the person is only the scope (the id). */
export type Viewer = { person: Pick<Person, 'id'>; companyId: CompanyId }
export type OfConnection = Viewer & { connectionId: ConnectionId }

/**
 * The one rule for "a Projeto can use this connection": it was tested and works. Publicar, the app's
 * door, the Builder's port, the Assistant's door (at the Início, the company's own list), the release
 * and the list's `access` all read this predicate; a screen renders the list's answer.
 */
export const usable = eq(connection.state, 'ACTIVE')

// Every column but `sealed`, which the company's role cannot read (U2's grant).
export const columns = {
  id: connection.id,
  connector: connection.connectorId,
  name: connection.name,
  slug: connection.slug,
  connectorVersion: connection.connectorVersion,
  state: connection.state,
  linkedById: connection.linkedBy,
  linkedByName: personNameColumn(connection.linkedBy),
  linkedAt: connection.linkedAt,
  testedAt: connection.testedAt,
  refusedAt: connection.refusedAt,
  testedById: connection.testedBy,
  testedByName: personNameColumn(connection.testedBy),
  accountLabel: connection.accountLabel,
}

const Row = z.object({
  id: ConnectionId,
  connector: z.string(),
  name: z.string(),
  slug: ConnectionSlug,
  connectorVersion: z.string(),
  state: z.enum(CONNECTION_STATES),
  linkedById: PersonId,
  linkedByName: z.string().nullable(),
  linkedAt: z.date(),
  testedAt: z.date().nullable(),
  refusedAt: z.date().nullable(),
  testedById: PersonId.nullable(),
  testedByName: z.string().nullable(),
  accountLabel: z.string().nullable(),
})

export function viewOf(found: unknown): Connection {
  const row = Row.parse(found)
  return {
    id: row.id,
    connector: row.connector,
    name: row.name,
    slug: row.slug,
    connectorVersion: row.connectorVersion,
    state: row.state,
    linkedBy: row.linkedByName === null ? null : { id: row.linkedById, name: row.linkedByName },
    linkedAt: row.linkedAt.toISOString(),
    testedAt: row.testedAt?.toISOString() ?? null,
    refusedAt: row.refusedAt?.toISOString() ?? null,
    testedBy:
      row.testedById === null || row.testedByName === null
        ? null
        : { id: row.testedById, name: row.testedByName },
    account: row.accountLabel === null ? null : { label: row.accountLabel },
    database: null,
  }
}

/** The person and the company of the session, who the admission door takes. */
export function whoOf(viewer: Viewer) {
  return { personId: viewer.person.id, companyId: viewer.companyId }
}

export function ofCompany(viewer: Pick<Viewer, 'companyId'>, id: ConnectionId) {
  return and(eq(connection.id, id), eq(connection.companyId, viewer.companyId))
}

/** What a connection's seal is bound to: copied to another row, company or connector, it does not open (S32). */
type Sealer = Readonly<{ id: string; auth: Readonly<{ kind: Connector['auth']['kind'] }> }>

/** A database source's login is pasted fields, so its seal is bound as a pasted connector's is. */
export function sealOf(source: Pick<DatabaseSource, 'id'>): Sealer {
  return { id: source.id, auth: { kind: 'client_credentials' } }
}

export function sealContext(row: { id: ConnectionId; companyId: CompanyId; connector: Sealer }) {
  return {
    purpose: 'connection',
    rowId: row.id,
    companyId: row.companyId,
    personId: null,
    kind: row.connector.auth.kind,
    provider: row.connector.id,
  } as const
}

const Sealed = z.object({ sealed: z.instanceof(Buffer), key_id: z.string().min(1) })

/** A connection's sealed credential, through the one function that hands it out (U2's grant). */
export async function sealedOf(tx: ReadTx, id: ConnectionId) {
  const result = await tx.execute(sql`select sealed, key_id from connectors.sealed_of(${id})`)
  if (result.rows[0] === undefined) throw new Failure('CONNECTION_NOT_FOUND')
  const found = Sealed.parse(result.rows[0])
  return { keyId: found.key_id, blob: found.sealed }
}

export async function viewIn(tx: ReadTx, viewer: Viewer, id: ConnectionId): Promise<Connection> {
  const [row] = await tx.select(columns).from(connection).where(ofCompany(viewer, id))
  if (row === undefined) throw new Failure('CONNECTION_NOT_FOUND')
  return viewOf(row)
}

export async function databaseSourceOf(deps: Deps, input: OfConnection) {
  const [row] = await deps.database.read(memberScope(whoOf(input)), (tx) =>
    tx
      .select({ connector: connection.connectorId })
      .from(connection)
      .where(ofCompany(input, input.connectionId)),
  )
  return deps.databases.find((each) => each.id === row?.connector)
}

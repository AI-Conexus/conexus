import type { Connector, ConnectorId } from '@conexus/connectors'
import type {
  CompanyId,
  Connection,
  ConversationId,
  OperationId,
  Person,
  ProjectId,
} from '@conexus/hub-api'
import { CONNECTION_STATES, ConnectionId, ConnectionSlug, PersonId } from '@conexus/hub-api'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure } from '../../platform/failure.ts'
import type { SealKeys } from '../../platform/seal.ts'
import type { Consumer } from '../access/public.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { memberNameColumn } from '../identity/public.ts'
import type { ConnectorApps } from './apps.ts'
import type { Executor } from './executor.ts'
import type { Limits } from './limits.ts'
import { connection } from './tables.ts'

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

export type Deps = {
  database: Database
  identity: IdentityPorts
  sealKeys: SealKeys
  executor: Executor
  limits: Limits
  log: FailureLog
  callDeadlineMs: number
  apps: ConnectorApps
  /** Each connector's double on this machine: the authorization page is placed on it too. */
  origins: ReadonlyMap<ConnectorId, string>
  /** The Hub's address as the browser sees it: the provider sends the person back to it. */
  publicOrigin: string
  /** The connectors the Hub knows: the kit's `CONNECTORS`; a test adds its own. */
  catalog: readonly Connector[]
  /** The machine's clock; a test injects its own (T20). */
  now: () => Date
  /** What the connection's lake copy owes before the connection goes, inside the transaction that deletes it; handed in by `main.ts` (a subject does not import another's inside). */
  leaveCopy: (
    at: { companyId: CompanyId; connectionId: ConnectionId },
    tx: CommandTx,
  ) => Promise<void>
  /** What the copy owes AWS before that transaction, through the person's own door. */
  drainCopy: (
    at: { companyId: CompanyId; connectionId: ConnectionId },
    door: <T>(work: (tx: CommandTx) => Promise<T>) => Promise<T>,
  ) => Promise<void>
  /** The one writer of the Registro (`hub/data`), handed in by `main.ts`. */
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
  linkedByName: memberNameColumn(connection.companyId, connection.linkedBy),
  linkedAt: connection.linkedAt,
  testedAt: connection.testedAt,
  testedById: connection.testedBy,
  testedByName: memberNameColumn(connection.companyId, connection.testedBy),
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
    testedBy:
      row.testedById === null || row.testedByName === null
        ? null
        : { id: row.testedById, name: row.testedByName },
    account: row.accountLabel === null ? null : { label: row.accountLabel },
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
export function sealContext(row: { id: ConnectionId; companyId: CompanyId; connector: Connector }) {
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
